// Bills (Round 2 tasks): a monthly recurring rule with a pay window (track_only,
// never auto-logged) plus an alert reminder (reminders.kind = 'bill',
// recurring_id = the rule). No second bill store.
const supabase = require('../config/supabase');
const store = require('./reminderStore');
const m = require('./reminderMath');
const { hasPayWindow, payStatus } = require('./payWindow');
const { getBangkokYmd } = require('./bangkokDay');

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_ALERT_MINUTES = -540; // 09:00 Bangkok on the due day (the occurrence is Bangkok midnight)
const validYmd = (s) => YMD.test(String(s)) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
const dueDay = (ymd) => Number(ymd.slice(8, 10));
const midnightISO = (ymd) => new Date(`${ymd}T00:00:00+07:00`).toISOString();

// The user's expense category for a bill: Bills, Utilities, Housing, Accommodation, else the first.
async function pickBillCategory(lineUserId) {
  const { data, error } = await supabase.from('categories').select('id, name').eq('line_user_id', lineUserId).eq('type', 'expense').order('created_at', { ascending: true });
  if (error) throw error;
  const list = data || [];
  for (const name of ['bills', 'utilities', 'housing', 'accommodation']) {
    const hit = list.find((c) => (c.name || '').trim().toLowerCase() === name);
    if (hit) return hit.id;
  }
  return list[0] ? list[0].id : null;
}

async function accountIsOwn(lineUserId, accountId) {
  const { data, error } = await supabase.from('accounts').select('id').eq('id', accountId).eq('line_user_id', lineUserId).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

// alert: { minutes?, importance? } -> { alert_minutes, importance } or { error }
function normalizeAlert(alert) {
  if (typeof alert !== 'object' || alert === null || Array.isArray(alert)) return { error: 'alert must be an object { minutes, importance } or null' };
  const { value, error } = m.normalizeInput({ title: 'x', alert_minutes: alert.minutes === undefined ? DEFAULT_ALERT_MINUTES : alert.minutes, importance: alert.importance === undefined ? 1 : alert.importance }, { partial: true });
  if (error) return { error };
  return { value: { alert_minutes: value.alert_minutes === undefined ? DEFAULT_ALERT_MINUTES : value.alert_minutes, importance: value.importance === undefined ? 1 : value.importance } };
}

async function linkedReminders(lineUserId, ruleId) {
  if (!(await store.hasTasksV2())) return [];
  const { data, error } = await supabase.from('reminders').select('*').eq('line_user_id', lineUserId).eq('recurring_id', ruleId).eq('kind', 'bill');
  if (error) throw error;
  return data || [];
}

// Create, update or remove the rule's alert reminder.
// alert: undefined = keep (but follow title/date/list changes), null = remove, object = set.
// -> { reminder } | { removed: true } | { error, status? } | {}
async function syncAlert(lineUserId, rule, { alert, dueYmd, listName, now = new Date() } = {}) {
  const existing = (await linkedReminders(lineUserId, rule.id))[0];
  if (alert === null) {
    if (existing) await store.deleteReminder(existing.id);
    return { removed: true };
  }
  let opts = null;
  if (alert !== undefined) {
    const n = normalizeAlert(alert);
    if (n.error) return { error: n.error };
    opts = n.value;
  }
  const title = rule.description || 'Bill';
  if (!existing) {
    if (alert === undefined && !dueYmd) return {};
    const ymd = dueYmd || getBangkokYmd(new Date(rule.next_run_date));
    const body = { title, kind: 'bill', repeat: 'monthly', all_day: true, remind_at: midnightISO(ymd), recurring_id: rule.id, importance: 1, alert_minutes: DEFAULT_ALERT_MINUTES, ...(opts || {}) };
    if (listName) body.list_name = listName;
    return store.createReminder(lineUserId, body, { now });
  }
  const patch = { title, ...(opts || {}) };
  if (listName) patch.list_name = listName;
  if (dueYmd) { patch.remind_at = midnightISO(dueYmd); patch.all_day = true; }
  return store.updateReminder(existing, patch, now);
}

// Mark the rule's current pay period paid. With log_on_paid, also logs the
// expense (-> transaction_id for Undo). Finishes the current occurrence of the
// linked bill reminder. -> { rule, transaction_id, already } | null (no such bill)
async function markBillPaid(lineUserId, ruleId, { channel, now = new Date() } = {}) {
  const { data: rule, error } = await supabase.from('recurring_transactions').select('*, categories ( id, name, type )').eq('id', ruleId).eq('line_user_id', lineUserId).maybeSingle();
  if (error) throw error;
  if (!rule || !hasPayWindow(rule)) return null;
  const { period } = payStatus(rule, now);
  if (rule.paid_period === period) return { rule, transaction_id: null, already: true };

  // Claim the period first with a conditional update, so two concurrent calls log once.
  const { data: claimed, error: claimError } = await supabase.from('recurring_transactions').update({ paid_period: period })
    .eq('id', ruleId).eq('line_user_id', lineUserId).or(`paid_period.is.null,paid_period.neq.${period}`).select('*, categories ( id, name, type )');
  if (claimError) throw claimError;
  if (!claimed || !claimed.length) return { rule, transaction_id: null, already: true };
  const updated = claimed[0];

  let transactionId = null;
  if (rule.log_on_paid && rule.type === 'expense') {
    try {
      const { createTransaction } = require('./transactionCreate');
      const result = await createTransaction({
        lineUserId, categoryId: rule.category_id, amount: Number(rule.amount), type: 'expense',
        description: rule.description || 'Bill', transactionDate: `${getBangkokYmd(now)}T12:00:00Z`,
        fromAccountId: rule.from_account_id || undefined, channel: channel || 'liff',
      });
      transactionId = (result.transaction || result).id;
    } catch (e) {
      await supabase.from('recurring_transactions').update({ paid_period: rule.paid_period || null }).eq('id', ruleId).eq('line_user_id', lineUserId);
      throw e;
    }
  }
  // What the linked reminder looked like before, so Undo can put it back.
  let restore = null;
  for (const r of await linkedReminders(lineUserId, ruleId)) {
    // Late payment: if the reminder already moved to a later month, it belongs to the next bill; leave it.
    const occ = getBangkokYmd(new Date(r.remind_at)).slice(0, 7);
    if (r.status === 'open' && occ <= String(period).slice(0, 7)) {
      restore = { reminder_id: r.id, remind_at: r.remind_at, end_at: r.end_at, next_fire_at: r.next_fire_at, fire_count: r.fire_count || 0 };
      await store.act(r, 'done', now).catch((e) => console.error('[bill] reminder not finished:', e.message));
    }
  }
  return { rule: updated, transaction_id: transactionId, already: false, restore };
}

// Undo: clear the period; delete the logged expense (balances restored) only if
// it matches this bill's payment (own entry, same amount and description); put the linked reminder back.
async function unmarkBillPaid(lineUserId, ruleId, { transactionId, restore } = {}) {
  const { data: rule, error: ruleError } = await supabase.from('recurring_transactions').select('*').eq('id', ruleId).eq('line_user_id', lineUserId).maybeSingle();
  if (ruleError) throw ruleError;
  if (!rule) return null;
  if (transactionId) {
    const { data: tx, error: txError } = await supabase.from('transactions').select('id, amount, description, type, created_at').eq('id', transactionId).eq('line_user_id', lineUserId).maybeSingle();
    if (txError) throw txError;
    const matches = tx && tx.type === 'expense' && Number(tx.amount) === Number(rule.amount) && (tx.description || '') === (rule.description || 'Bill');
    if (tx && !matches) return { error: 'That entry is not this bill\'s payment', status: 400 };
    if (tx) await require('./transactionUndo').undoTransaction(lineUserId, transactionId);
  }
  const { data, error } = await supabase.from('recurring_transactions').update({ paid_period: null }).eq('id', ruleId).eq('line_user_id', lineUserId).select('*, categories ( id, name, type )').maybeSingle();
  if (error) throw error;
  const ok = (v) => v === null || (typeof v === 'string' && !Number.isNaN(new Date(v).getTime()));
  if (data && restore && typeof restore === 'object' && restore.reminder_id && restore.remind_at && ok(restore.remind_at) && ok(restore.end_at === undefined ? null : restore.end_at) && ok(restore.next_fire_at === undefined ? null : restore.next_fire_at)
    && (!restore.end_at || new Date(restore.end_at) >= new Date(restore.remind_at))) {
    const patch = { status: 'open', done_at: null, remind_at: restore.remind_at, end_at: restore.end_at || null, next_fire_at: restore.next_fire_at || null, fire_count: Number(restore.fire_count) || 0 };
    const { error: rError } = await supabase.from('reminders').update(patch).eq('id', restore.reminder_id).eq('line_user_id', lineUserId).eq('recurring_id', ruleId).eq('kind', 'bill');
    if (rError) console.error('[bill] reminder not restored:', rError.message);
  }
  return data;
}

module.exports = { DEFAULT_ALERT_MINUTES, validYmd, dueDay, midnightISO, pickBillCategory, accountIsOwn, syncAlert, linkedReminders, markBillPaid, unmarkBillPaid };
