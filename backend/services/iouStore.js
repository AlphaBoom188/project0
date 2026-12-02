// People: IOUs outside group bills (migration 035). "Ann owes you ฿450" /
// "You owe Ann ฿450", an optional reminder (a normal reminders row), settled
// by a transfer slip (private payment-slips bucket) or marked by hand.
// Rows hold extracted fields only, never the message they came from.
const crypto = require('crypto');
const supabase = require('../config/supabase');
const { validAmount, validDate, cleanText } = require('./guardrails');

const DIRECTIONS = ['they_owe_me', 'i_owe_them'];
const COLUMNS = 'id, person_name, direction, amount, note, due_date, reminder_id, status, settled_at, settled_method, slip_path, source, created_at';
const MAX_OPEN = 200;

class MigrationNeeded extends Error {
  constructor() { super('People needs database migration 035'); this.code = 'migration_needed'; }
}
const missing = (error) => error && /ious|schema cache|does not exist|PGRST205|42P01/i.test(`${error.code} ${error.message}`);
const check = (error) => { if (missing(error)) throw new MigrationNeeded(); if (error) throw error; };

// Body -> { value } | { error }. Shared by the app and Forward to Muek.
function normalize(body, { partial = false } = {}) {
  const v = {};
  if (!partial || body.person_name !== undefined) {
    const name = cleanText(body.person_name, 60);
    if (!name) return { error: 'Who is it? Add a name.' };
    v.person_name = name;
  }
  if (!partial || body.direction !== undefined) {
    if (!DIRECTIONS.includes(body.direction)) return { error: 'direction must be they_owe_me or i_owe_them' };
    v.direction = body.direction;
  }
  if (!partial || body.amount !== undefined) {
    const amount = validAmount(body.amount);
    if (amount === null) return { error: 'Amount must be more than 0 and at most ฿1,000,000' };
    v.amount = amount;
  }
  if (body.note !== undefined) v.note = cleanText(body.note, 120) || null;
  if (body.due_date !== undefined) {
    if (body.due_date === null || body.due_date === '') v.due_date = null;
    else {
      const d = validDate(body.due_date);
      if (!d) return { error: 'due_date must be YYYY-MM-DD within a year' };
      v.due_date = d;
    }
  }
  return { value: v };
}

// "Ann owes you ฿450" / "You owe Ann ฿450" (also the reminder title).
function label(iou, lang = 'en') {
  const { baht } = require('./voice');
  const amount = baht(iou.amount);
  if (lang === 'th') return iou.direction === 'they_owe_me' ? `${iou.person_name} ติดคุณ ${amount}` : `คุณติด ${iou.person_name} ${amount}`;
  return iou.direction === 'they_owe_me' ? `${iou.person_name} owes you ${amount}` : `You owe ${iou.person_name} ${amount}`;
}

async function list(lineUserId) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [open, settled] = await Promise.all([
    supabase.from('ious').select(COLUMNS).eq('line_user_id', lineUserId).eq('status', 'open').order('created_at', { ascending: false }).limit(MAX_OPEN),
    supabase.from('ious').select(COLUMNS).eq('line_user_id', lineUserId).eq('status', 'settled').gte('settled_at', since).order('settled_at', { ascending: false }).limit(20),
  ]);
  check(open.error);
  check(settled.error);
  const sum = (dir) => open.data.filter((i) => i.direction === dir).reduce((s, i) => s + Number(i.amount), 0);
  return { open: open.data, settled: settled.data, owed_to_me: sum('they_owe_me'), i_owe: sum('i_owe_them') };
}

async function get(lineUserId, id) {
  const { data, error } = await supabase.from('ious').select(COLUMNS).eq('id', id).eq('line_user_id', lineUserId).maybeSingle();
  check(error);
  return data;
}

// A reminder for this IOU at 09:00 Bangkok on `ymd` (default tomorrow).
async function addReminder(lineUserId, iou, { ymd = null, lang = 'en', now = new Date() } = {}) {
  const { getBangkokYmd } = require('./bangkokDay');
  const day = ymd || getBangkokYmd(new Date(now.getTime() + 86400000));
  const remindAt = new Date(`${day}T02:00:00Z`); // 09:00 Bangkok
  const at = remindAt > now ? remindAt : new Date(`${getBangkokYmd(new Date(now.getTime() + 86400000))}T02:00:00Z`);
  const title = lang === 'th' ? (iou.direction === 'they_owe_me' ? `ทวงเงิน ${label(iou, 'th')}` : `โอนคืน ${iou.person_name} ${require('./voice').baht(iou.amount)}`) : (iou.direction === 'they_owe_me' ? `Ask ${iou.person_name} for ${require('./voice').baht(iou.amount)}` : `Pay ${iou.person_name} back ${require('./voice').baht(iou.amount)}`);
  const { reminder, error } = await require('./reminderStore').createReminder(lineUserId, { title, category: 'finance', remind_at: at.toISOString() }, { now });
  if (error) return { error };
  const { data, error: dbError } = await supabase.from('ious').update({ reminder_id: reminder.id, updated_at: new Date().toISOString() }).eq('id', iou.id).eq('line_user_id', lineUserId).select(COLUMNS).single();
  check(dbError);
  return { iou: data, reminder };
}

// -> { iou } | { error }
async function create(lineUserId, body, { source = 'app', remind = false, lang = 'en', now = new Date() } = {}) {
  const { value, error } = normalize(body);
  if (error) return { error };
  const { count, error: countError } = await supabase.from('ious').select('id', { count: 'exact', head: true }).eq('line_user_id', lineUserId).eq('status', 'open');
  check(countError);
  if (count >= MAX_OPEN) return { error: `You have ${MAX_OPEN} open IOUs. Settle or delete some first.` };
  const { data, error: dbError } = await supabase.from('ious').insert({ line_user_id: lineUserId, ...value, source }).select(COLUMNS).single();
  check(dbError);
  if (!remind) return { iou: data };
  const withReminder = await addReminder(lineUserId, data, { ymd: data.due_date, lang, now });
  return { iou: withReminder.iou || data, reminderError: withReminder.error };
}

async function update(lineUserId, id, body) {
  const { value, error } = normalize(body, { partial: true });
  if (error) return { error };
  const { data, error: dbError } = await supabase.from('ious').update({ ...value, updated_at: new Date().toISOString() }).eq('id', id).eq('line_user_id', lineUserId).select(COLUMNS).maybeSingle();
  check(dbError);
  return data ? { iou: data } : { notFound: true };
}

async function closeReminder(lineUserId, reminderId) {
  if (!reminderId) return;
  const store = require('./reminderStore');
  const r = await store.getReminder(reminderId).catch(() => null);
  if (r && r.line_user_id === lineUserId && r.status === 'open') await store.act(r, 'done').catch(() => {});
}

async function removeSlip(path) {
  if (!path) return;
  const { SLIP_BUCKET } = require('./groupLedger');
  await supabase.storage.from(SLIP_BUCKET).remove([path]).then(({ error }) => error && console.error('[iou] slip cleanup failed:', error.message), () => {});
}

// Settled, with a slip photo (stored privately) or by hand. -> { iou } | { notFound } | { already }
async function settle(lineUserId, id, { imageBuffer = null } = {}) {
  const iou = await get(lineUserId, id);
  if (!iou) return { notFound: true };
  if (iou.status === 'settled') return { already: true, iou };
  let path = null;
  if (imageBuffer) {
    const sharp = require('sharp');
    const { SLIP_BUCKET } = require('./groupLedger');
    const jpeg = await sharp(imageBuffer).rotate().resize({ width: 1080, withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer();
    path = `${lineUserId}/iou-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
    const { error } = await supabase.storage.from(SLIP_BUCKET).upload(path, jpeg, { contentType: 'image/jpeg', upsert: false });
    if (error) throw error;
  }
  const { data, error } = await supabase.from('ious').update({ status: 'settled', settled_at: new Date().toISOString(), settled_method: path ? 'slip' : 'marked', slip_path: path, updated_at: new Date().toISOString() })
    .eq('id', id).eq('line_user_id', lineUserId).eq('status', 'open').select(COLUMNS).maybeSingle();
  if (error || !data) { await removeSlip(path); check(error); return { already: true, iou }; }
  await closeReminder(lineUserId, iou.reminder_id);
  return { iou: data };
}

// Undo of Settle: open again, slip removed.
async function reopen(lineUserId, id) {
  const iou = await get(lineUserId, id);
  if (!iou) return { notFound: true };
  const { data, error } = await supabase.from('ious').update({ status: 'open', settled_at: null, settled_method: null, slip_path: null, updated_at: new Date().toISOString() })
    .eq('id', id).eq('line_user_id', lineUserId).select(COLUMNS).single();
  check(error);
  await removeSlip(iou.slip_path);
  return { iou: data };
}

async function remove(lineUserId, id) {
  const iou = await get(lineUserId, id);
  if (!iou) return;
  const { error } = await supabase.from('ious').delete().eq('id', id).eq('line_user_id', lineUserId);
  check(error);
  await removeSlip(iou.slip_path);
  if (iou.reminder_id) await require('./reminderStore').deleteReminder(iou.reminder_id).catch(() => {});
}

async function signSlip(path) {
  return require('./groupLedger').signSlip(path);
}

module.exports = { list, get, create, update, settle, reopen, remove, addReminder, normalize, label, signSlip, MigrationNeeded, DIRECTIONS };
