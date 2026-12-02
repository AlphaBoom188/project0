// Forward to Muek in the 1:1 chat (services/forwardExtract.js): a forwarded
// or pasted chat, or a chat screenshot, gets ONE "Found in this message" card
// with up to 3 items (expense, payback, dated to-do) and Save · Remind me ·
// Ignore. The items wait in memory for 10 minutes (pendingConfirmations);
// the message itself is never stored or logged, and a screenshot's receipt
// thumbnail is deleted straight away. Paybacks go to People (iouStore).
const supabase = require('../config/supabase');
const forward = require('../services/forwardExtract');
const pending = require('../services/pendingConfirmations');
const cards = require('../services/chatCards');
const { say, baht } = require('../services/voice');
const { replyMessages } = require('../services/lineMessagingClient');
const { getBangkokYmd } = require('../services/bangkokDay');

const log = (...args) => console.log('[line-forward]', ...args); // ids and counts only
const reply = (event, messages) => replyMessages(event.replyToken, Array.isArray(messages) ? messages : [typeof messages === 'string' ? { type: 'text', text: messages } : messages]);

async function displayName(lineUserId) {
  const { data } = await supabase.from('users').select('display_name').eq('line_user_id', lineUserId).maybeSingle();
  return (data && data.display_name) || '';
}

async function answer(event, lineUserId, items, { lang, image = false }) {
  if (!items.length) return reply(event, say('fwd.none', lang));
  const token = pending.create({ lineUserId, kind: 'forward', items, lang });
  return reply(event, cards.foundCard({ token, lang, items, image }));
}

// -> true when handled (the text looked forwarded)
async function handleForwardText(event, lineUserId, text, { lang }) {
  const said = forward.looksForwarded(text);
  if (!said) return false;
  const me = await displayName(lineUserId);
  const { items, source } = await forward.extractFromText(lineUserId, text, said, { me });
  log('text:', lineUserId, `${said.length} lines`, `${items.length} items (${source})`);
  await answer(event, lineUserId, items, { lang });
  return true;
}

async function handleForwardImage(event, lineUserId, imageBase64, { lang }) {
  const me = await displayName(lineUserId);
  const { items } = await forward.extractFromImage(lineUserId, imageBase64, { me });
  log('image:', lineUserId, `${items.length} items`);
  return answer(event, lineUserId, items, { lang, image: true });
}

// 09:00 Bangkok on a YYYY-MM-DD (or tomorrow when none / already past).
function nineAm(ymd, now = new Date()) {
  const tomorrow = getBangkokYmd(new Date(now.getTime() + 86400000));
  const at = new Date(`${ymd || tomorrow}T02:00:00Z`);
  return at > now ? at : new Date(`${tomorrow}T02:00:00Z`);
}

async function saveItem(lineUserId, item, { remind, lang }) {
  if (item.kind === 'expense') {
    const { categorize } = require('../services/textExpenseParser');
    const { createTransaction } = require('../services/transactionCreate');
    let cat = await categorize(lineUserId, item.title || '', 'expense').catch(() => ({ id: null }));
    if (!cat.id) {
      const { data } = await supabase.from('categories').select('id, name').eq('line_user_id', lineUserId).eq('type', 'expense').order('name');
      cat = (data || []).find((c) => c.name === 'Others') || (data || [])[0] || {};
    }
    if (!cat.id) return null;
    const date = item.date ? `${item.date}T12:00:00Z` : new Date().toISOString();
    await createTransaction({ lineUserId, categoryId: cat.id, amount: item.amount, type: 'expense', description: item.title, transactionDate: date, channel: 'line_chat' });
    return `${item.title || say('fwd.spent', lang)} ${baht(item.amount)}`;
  }
  if (item.kind === 'payback') {
    const ious = require('../services/iouStore');
    const out = await ious.create(lineUserId, { person_name: item.person, direction: item.direction, amount: item.amount, note: item.title, due_date: item.date }, { source: 'forward', remind, lang });
    if (out.error) return null;
    return ious.label(out.iou, lang);
  }
  // To-do: with a date (or Remind me) it's a reminder at 09:00, else an open to-do.
  const store = require('../services/reminderStore');
  const remindAt = item.date || remind ? nineAm(item.date).toISOString() : undefined;
  const { error } = await store.createReminder(lineUserId, { title: item.title, ...(remindAt ? { remind_at: remindAt } : {}) });
  if (error) return null;
  return item.title;
}

// act=fwdsave|fwdremind|fwdignore&token=
async function handleForwardAction(event, lineUserId, act, params, lang) {
  const token = params.get('token');
  const data = pending.get(token);
  if (act === 'fwdignore') {
    pending.remove(token);
    return reply(event, say('cancelled', (data && data.lang) || lang));
  }
  if (!data || data.lineUserId !== lineUserId || data.kind !== 'forward') return reply(event, say('ask.expired', lang));
  pending.remove(token);
  const remind = act === 'fwdremind';
  const l = data.lang || lang;
  const saved = [];
  let failed = 0;
  for (const item of data.items) {
    try {
      const label = await saveItem(lineUserId, item, { remind, lang: l });
      if (label) saved.push(label); else failed += 1;
    } catch (error) {
      failed += 1;
      console.error('[line-forward] save failed:', item.kind, error.message); // the kind only
    }
  }
  log('saved:', lineUserId, `${saved.length} saved, ${failed} failed`, remind ? 'with reminders' : '');
  const lines = [];
  if (saved.length) lines.push(say(remind ? 'fwd.saved.remind' : 'fwd.saved', l, { list: saved.join(', ') }));
  if (failed) lines.push(say('fwd.partial', l));
  return reply(event, lines.join('\n'));
}

module.exports = { handleForwardText, handleForwardImage, handleForwardAction, nineAm };
