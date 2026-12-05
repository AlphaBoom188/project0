// Recurring pay windows: start-day reminder, overdue reminder the day after the
// end day, per-month paid tracking. Needs migration 014 (paid_period).
const { BACKEND, BASE } = require('../lib');
const { createClient } = require('@supabase/supabase-js');

const pushed = [];
const clientPath = require.resolve(`${BACKEND}/services/lineMessagingClient.js`);
require.cache[clientPath] = {
  id: clientPath, filename: clientPath, loaded: true,
  exports: { async replyText() {}, async replyConfirmationCard() {}, async getImageBuffer() {}, async pushText(to, text) { pushed.push({ to, text }); }, async pushMessages(to, messages) { pushed.push({ to, text: messages[0].altText, messages }); } },
};
const { payStatus, remindersDueToday, periodFor } = require(`${BACKEND}/services/payWindow.js`);
const { sendPayWindowReminders } = require(`${BACKEND}/jobs/payWindowReminders.js`);
const { dispatchDueReminders } = require(`${BACKEND}/jobs/reminderDispatch.js`);
const { getBangkokYmd } = require(`${BACKEND}/services/bangkokDay.js`);

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const U = 'test_pay_window';
const U2 = 'test_pay_window_b';
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures++; };
const api = (p, o = {}) =>
  fetch(`${BASE}/api${p}`, { headers: { 'Content-Type': 'application/json' }, ...o }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const at = (ymd) => new Date(`${ymd}T09:00:00+07:00`); // 09:00 Bangkok, when the job runs
const rule = (start, end, extra = {}) => ({ frequency: 'monthly', is_active: true, pay_start_day: start, pay_end_day: end, paid_period: null, ...extra });
const kinds = (r) => r.map((x) => `${x.kind}:${x.period}`).join(',');

async function cleanup() {
  for (const u of [U, U2]) for (const t of ['reminders', 'recurring_transactions', 'transactions', 'accounts', 'categories', 'users']) await db.from(t).delete().eq('line_user_id', u);
}

(async () => {
  // ---- date logic ----
  assert(kinds(remindersDueToday(rule(1, 5), at('2026-11-01'))) === 'due:2026-11-01', 'window 1-5: due reminder on the 1st');
  assert(kinds(remindersDueToday(rule(1, 5), at('2026-11-03'))) === '', 'no reminder mid-window');
  assert(kinds(remindersDueToday(rule(1, 5), at('2026-11-06'))) === 'overdue:2026-11-01', 'overdue reminder the day after the end day');
  assert(kinds(remindersDueToday(rule(1, 5), at('2026-11-07'))) === '', 'overdue reminder only once');
  assert(kinds(remindersDueToday(rule(1, 5, { paid_period: '2026-11-01' }), at('2026-11-06'))) === '', 'marked paid for the month -> no overdue');
  assert(kinds(remindersDueToday(rule(1, 5, { paid_period: '2026-10-01' }), at('2026-11-01'))) === 'due:2026-11-01', "last month's payment doesn't cover this month");
  assert(kinds(remindersDueToday(rule(28, 3), at('2026-11-28'))) === 'due:2026-11-01', 'wrapping window 28-3: due on the 28th');
  assert(kinds(remindersDueToday(rule(28, 3), at('2026-12-04'))) === 'overdue:2026-11-01', "wrapping window: overdue on the 4th of next month, for last month's period");
  const feb = periodFor(rule(25, 31), 2027, 1);
  assert(feb.end === '2027-02-28' && feb.overdueFrom === '2027-03-01', `day 31 clamps to Feb 28 (got ${JSON.stringify(feb)})`);
  assert(kinds(remindersDueToday(rule(null, 5), at('2026-11-06'))) === 'overdue:2026-11-01', 'end day only: overdue reminder, no due reminder');
  assert(kinds(remindersDueToday(rule(1, 5, { frequency: 'weekly' }), at('2026-11-01'))) === '', 'non-monthly rules never remind');
  assert(kinds(remindersDueToday(rule(1, 5, { is_active: false }), at('2026-11-01'))) === '', 'paused rules never remind');
  const st = payStatus(rule(1, 5), at('2026-11-07'));
  assert(st.period === '2026-11-01' && !st.paid && st.overdue, `status after the window: overdue (got ${JSON.stringify(st)})`);
  assert(payStatus(rule(1, 5, { frequency: 'yearly' })) === null, 'no pay_status for non-monthly rules');

  // ---- the job, against the DB ----
  await cleanup();
  await api('/users', { method: 'POST', body: JSON.stringify({ line_user_id: U, display_name: 'Pay Window Test' }) });
  await api(`/users/${U}/preferences`, { method: 'PATCH', body: JSON.stringify({ bot_language: 'th' }) }); // Thai cards (new users default to English)
  const [cat] = (await api(`/categories/${U}?type=expense`)).body.categories;
  const mk = (body) => api(`/recurring/${U}`, { method: 'POST', body: JSON.stringify({ category_id: cat.id, amount: 15000, type: 'expense', frequency: 'monthly', start_date: '2030-01-01', ...body }) });
  const rent = (await mk({ description: 'Rent', pay_start_day: 1, pay_end_day: 5 })).body.recurring;
  const weekly = (await mk({ description: 'Gym', frequency: 'weekly', pay_start_day: 1, pay_end_day: 5 })).body.recurring;
  assert(rent && rent.pay_status && 'paid' in rent.pay_status, `created rule comes back with pay_status (got ${JSON.stringify(rent?.pay_status)})`);

  pushed.length = 0;
  await sendPayWindowReminders({ lineUserId: U, now: at('2026-11-01') });
  assert(pushed.length === 1 && /1–5 พ\.ย\./.test(JSON.stringify(pushed[0].messages).replace(/\u200b/g, '')) && /ครบกำหนดวันนี้/.test(pushed[0].text) && /Rent/.test(pushed[0].text) && /฿15,000/.test(pushed[0].text) && pushed[0].messages[0].quickReply.items.map((i) => i.action.data || '').some((d) => d.startsWith('act=paid&id=')), `job sends the due card with Mark paid (got ${JSON.stringify(pushed.map((p) => p.text))})`);
  pushed.length = 0;
  await sendPayWindowReminders({ lineUserId: U, now: at('2026-11-06') });
  assert(pushed.length === 1 && /เลยกำหนด 1 วัน/.test(pushed[0].text) && /Rent/.test(pushed[0].text), `job sends the overdue card (got ${JSON.stringify(pushed.map((p) => p.text))})`);
  await db.from('recurring_transactions').update({ paid_period: '2026-11-01' }).eq('id', rent.id);
  pushed.length = 0;
  await sendPayWindowReminders({ lineUserId: U, now: at('2026-11-06') });
  assert(pushed.length === 0, `paid for the month -> job stays quiet (got ${pushed.length})`);
  await db.from('recurring_transactions').update({ paid_period: null }).eq('id', rent.id);
  await db.from('users').update({ notifications_enabled: false }).eq('line_user_id', U);
  pushed.length = 0;
  await sendPayWindowReminders({ lineUserId: U, now: at('2026-11-06') });
  assert(pushed.length === 0, 'notifications_enabled=false -> no reminder');
  await db.from('users').update({ notifications_enabled: true }).eq('line_user_id', U);

  // ---- mark paid API (current period) ----
  const list = (await api(`/recurring/${U}`)).body.recurring;
  const listed = list.find((r) => r.id === rent.id);
  assert(listed.pay_status && listed.pay_status.paid === false, 'GET lists pay_status, unpaid');
  assert(list.find((r) => r.id === weekly.id).pay_status === null, 'weekly rule: pay_status null');
  const paid = await api(`/recurring/${U}/${rent.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: true }) });
  assert(paid.status === 200 && paid.body.recurring.pay_status.paid === true && paid.body.recurring.paid_period === listed.pay_status.period,
    `mark paid stores the current period (got ${paid.status} ${JSON.stringify(paid.body.recurring?.pay_status)})`);
  const undo = await api(`/recurring/${U}/${rent.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: false }) });
  assert(undo.body.recurring.pay_status.paid === false && undo.body.recurring.paid_period === null, 'undo clears it');
  assert((await api(`/recurring/${U}/${weekly.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: true }) })).status === 400, 'weekly rule cannot be marked paid -> 400');
  assert((await api(`/recurring/${U}/${rent.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: 'yes' }) })).status === 400, 'non-boolean paid -> 400');
  assert((await api(`/recurring/${U}/00000000-0000-4000-8000-000000000000/paid`, { method: 'PATCH', body: JSON.stringify({ paid: true }) })).status === 404, 'unknown rule -> 404');
  assert((await api(`/recurring/test_someone_else/${rent.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: true }) })).status === 404, "another user's rule -> 404");

  // ---- bills (Round 2): a rule with a pay window + an alert reminder ----
  const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });
  const today = getBangkokYmd();
  const acct = (await post(`/accounts/${U}`, { account_name: 'Bill Bank', account_type: 'bank', balance: 1000 })).body.account;
  const mkCat = (name) => post(`/categories/${U}`, { name, type: 'expense' });
  await mkCat('Utilities');
  const bill1 = await post(`/recurring/${U}`, { due_date: '2030-03-15', amount: 800, description: 'Electric', list_name: 'Home', from_account_id: acct.id, log_on_paid: true });
  assert(bill1.status === 201, `bill create -> 201 (got ${bill1.status} ${JSON.stringify(bill1.body)})`);
  const br = bill1.body.recurring, brem = bill1.body.bill_reminder;
  assert(br.frequency === 'monthly' && br.track_only === true && br.pay_start_day === 15 && br.pay_end_day === 15 && br.log_on_paid === true && br.from_account_id === acct.id && br.next_run_date.startsWith('2030-03-15'), `bill rule: monthly, track-only, due day 15, log_on_paid, account (got ${JSON.stringify(br)})`);
  assert(br.categories.name === 'Utilities', `category auto: Utilities (got ${br.categories?.name})`);
  assert(brem && brem.kind === 'bill' && brem.recurring_id === br.id && brem.alert_minutes === -540 && brem.importance === 1 && brem.all_day === true && brem.repeat === 'monthly' && brem.list_name === 'Home' && brem.remind_at === '2030-03-14T17:00:00+00:00' || brem.remind_at === '2030-03-14T17:00:00.000Z', `linked bill reminder: default alert 09:00 on the day, Important, monthly, list (got ${JSON.stringify(brem)})`);
  assert(new Date(brem.next_fire_at).toISOString() === '2030-03-15T02:00:00.000Z', `reminder fires 09:00 Bangkok on the due day (got ${brem.next_fire_at})`);
  await mkCat('Bills');
  const bill2 = await post(`/recurring/${U}`, { due_date: '2030-03-20', amount: 100, description: 'Water', alert: { minutes: 60, importance: 2 } });
  assert(bill2.body.recurring.categories.name === 'Bills' && bill2.body.bill_reminder.alert_minutes === 60 && bill2.body.bill_reminder.importance === 2 && bill2.body.bill_reminder.list_name, `category Bills wins over Utilities; custom alert kept (got ${JSON.stringify(bill2.body.bill_reminder)})`);
  const bill3 = await post(`/recurring/${U}`, { due_date: '2030-03-20', amount: 5, description: 'No alert', alert: null });
  assert(bill3.status === 201 && !bill3.body.bill_reminder && (await db.from('reminders').select('id').eq('recurring_id', bill3.body.recurring.id)).data.length === 0, 'alert: null -> no linked reminder');
  assert((await post(`/recurring/${U}`, { due_date: 'soon', amount: 5 })).status === 400, 'bad due_date -> 400');
  await api('/users', { method: 'POST', body: JSON.stringify({ line_user_id: U2, display_name: 'Pay Window B' }) });
  const acct2 = (await post(`/accounts/${U2}`, { account_name: 'Other', account_type: 'bank', balance: 5 })).body.account;
  assert((await post(`/recurring/${U}`, { due_date: '2030-03-20', amount: 5, from_account_id: acct2.id })).status === 400, "from_account_id of another user -> 400");
  const upd = await api(`/recurring/${U}/${bill2.body.recurring.id}`, { method: 'PUT', body: JSON.stringify({ due_date: '2030-04-02', from_account_id: acct2.id }) });
  assert(upd.status === 400, "PUT with another user's account -> 400");
  const upd2 = await api(`/recurring/${U}/${bill2.body.recurring.id}`, { method: 'PUT', body: JSON.stringify({ due_date: '2030-04-02', list_name: 'Water' }) });
  assert(upd2.status === 200 && upd2.body.recurring.pay_start_day === 2 && upd2.body.bill_reminder.list_name === 'Water' && upd2.body.bill_reminder.remind_at.startsWith('2030-04-01T17:00'), `PUT due_date moves the rule and the reminder (got ${JSON.stringify(upd2.body.bill_reminder)})`);
  const upd3 = await api(`/recurring/${U}/${bill2.body.recurring.id}`, { method: 'PUT', body: JSON.stringify({ alert: null }) });
  assert(upd3.status === 200 && (await db.from('reminders').select('id').eq('recurring_id', bill2.body.recurring.id)).data.length === 0, 'PUT alert: null removes the reminder');

  // Mark paid: due today so the period has started
  const mkBill = async (body) => (await post(`/recurring/${U}`, { due_date: today, amount: 250, description: 'Phone', ...body })).body;
  const noLog = await mkBill({ description: 'Phone', log_on_paid: false });
  const p1 = await api(`/recurring/${U}/${noLog.recurring.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: true }) });
  assert(p1.status === 200 && p1.body.recurring.pay_status.paid === true && !p1.body.transaction_id, 'paid without log_on_paid: no expense');
  const remAfter = (await db.from('reminders').select('*').eq('id', noLog.bill_reminder.id).single()).data;
  assert(remAfter.status === 'open' && new Date(remAfter.remind_at) > new Date(), 'paid finishes the occurrence: the reminder moves to next month');
  // late payment: markBillPaid only finishes an occurrence in the paid month or earlier
  const late = await mkBill({ description: 'Late', log_on_paid: false });
  const farMs = new Date(Date.now() + 70 * 86400000).toISOString();
  await db.from('reminders').update({ remind_at: farMs, next_fire_at: farMs }).eq('id', late.bill_reminder.id);
  const store = require(`${BACKEND}/services/reminderStore.js`);
  const realAct = store.act; const acted = [];
  store.act = async (r, ...rest) => { acted.push(r.id); return realAct(r, ...rest); };
  await require(`${BACKEND}/services/bills.js`).markBillPaid(U, late.recurring.id, { channel: 'liff' });
  assert(!acted.includes(late.bill_reminder.id), 'paying late leaves a reminder that already moved to a later month alone');
  const cur = await mkBill({ description: 'OnTime', log_on_paid: false });
  const dueMs = new Date(`${today}T00:00:00+07:00`).toISOString();
  await db.from('reminders').update({ remind_at: dueMs, next_fire_at: dueMs }).eq('id', cur.bill_reminder.id); // this month's occurrence, still open
  await require(`${BACKEND}/services/bills.js`).markBillPaid(U, cur.recurring.id, { channel: 'liff' });
  store.act = realAct;
  assert(acted.includes(cur.bill_reminder.id), 'paying on time still finishes the current occurrence');
  const txBefore = (await db.from('transactions').select('id').eq('line_user_id', U)).data.length;
  const logged = await mkBill({ description: 'Gym', log_on_paid: true, from_account_id: acct.id });
  const p2 = await api(`/recurring/${U}/${logged.recurring.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: true }) });
  const tx = p2.body.transaction_id && (await db.from('transactions').select('*').eq('id', p2.body.transaction_id).maybeSingle()).data;
  assert(tx && Number(tx.amount) === 250 && tx.type === 'expense' && tx.from_account_id === acct.id && tx.description === 'Gym' && tx.category_id === logged.recurring.category_id, `paid with log_on_paid: expense created (got ${JSON.stringify(tx)})`);
  const bal1 = Number((await db.from('accounts').select('balance').eq('id', acct.id).single()).data.balance);
  assert(bal1 === 750, `account balance moved (got ${bal1})`);
  const p2b = await api(`/recurring/${U}/${logged.recurring.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: true }) });
  assert(!p2b.body.transaction_id && (await db.from('transactions').select('id').eq('line_user_id', U)).data.length === txBefore + 1, 'marking paid twice does not log twice');
  const u2 = await api(`/recurring/${U}/${logged.recurring.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: false, transaction_id: p2.body.transaction_id }) });
  const bal2 = Number((await db.from('accounts').select('balance').eq('id', acct.id).single()).data.balance);
  assert(u2.body.recurring.paid_period === null && (await db.from('transactions').select('id').eq('id', p2.body.transaction_id)).data.length === 0 && bal2 === 1000, `Undo: period cleared, expense deleted, balance back (got ${bal2})`);

  // the reminder's Done is Mark paid
  const viaDone = await mkBill({ description: 'Net', log_on_paid: true, from_account_id: acct.id });
  const d1 = await post(`/reminders/${U}/${viaDone.bill_reminder.id}/done`, {});
  const ruleD = (await db.from('recurring_transactions').select('paid_period').eq('id', viaDone.recurring.id).single()).data;
  assert(d1.status === 200 && d1.body.transaction_id && ruleD.paid_period, `reminder Done marks the rule paid and logs the expense (got ${d1.status} ${JSON.stringify(d1.body.transaction_id)})`);

  // jobs
  const due11 = await mkBill({ due_date: '2026-11-01', description: 'Electric Nov' });
  pushed.length = 0;
  await sendPayWindowReminders({ lineUserId: U, now: at('2026-11-01') });
  assert(!pushed.some((p) => /Electric Nov/.test(p.text)), 'payWindowReminders skips the due push when a bill reminder is open');
  await sendPayWindowReminders({ lineUserId: U, now: at('2026-11-02') });
  assert(pushed.some((p) => /Electric Nov/.test(p.text) && /เลยกำหนด/.test(p.text)), 'the overdue push stays');
  await db.from('reminders').update({ status: 'done' }).eq('id', due11.bill_reminder.id);
  pushed.length = 0;
  await sendPayWindowReminders({ lineUserId: U, now: at('2026-11-01') });
  assert(pushed.some((p) => /Electric Nov/.test(p.text)), 'without an open bill reminder the due push is sent');

  const fire = (id) => db.from('reminders').update({ next_fire_at: new Date(Date.now() - 60000).toISOString(), fire_count: 0 }).eq('id', id);
  const d2 = await mkBill({ description: 'Cable', log_on_paid: false });
  await fire(d2.bill_reminder.id);
  pushed.length = 0;
  await dispatchDueReminders({ ids: [d2.bill_reminder.id] });
  const cardPush = pushed.find((p) => p.to === U);
  assert(cardPush && /Cable/.test(cardPush.text) && cardPush.messages[0].quickReply.items.some((i) => (i.action.data || '').startsWith('act=paid&id=')), `first push of a bill is the bill card with Mark paid (got ${JSON.stringify(pushed.map((p) => p.text))})`);
  const d3 = await mkBill({ description: 'Rent2', log_on_paid: false });
  await api(`/recurring/${U}/${d3.recurring.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: true }) });
  await db.from('reminders').update({ remind_at: new Date(Date.now() - 3600000).toISOString(), next_fire_at: new Date(Date.now() - 60000).toISOString(), fire_count: 0 }).eq('id', d3.bill_reminder.id);
  pushed.length = 0;
  await dispatchDueReminders({ ids: [d3.bill_reminder.id] });
  const after3 = (await db.from('reminders').select('next_fire_at, fire_count').eq('id', d3.bill_reminder.id).single()).data;
  assert(pushed.length === 0 && after3.fire_count === 0 && (!after3.next_fire_at || new Date(after3.next_fire_at) > new Date()), 'dispatch: a bill already paid for the period is finished without a push');

  // ---- review fixes: end_at, double log, undo restore, foreign transaction, REST bills, scoped reads ----
  const bills = require(`${BACKEND}/services/bills.js`);
  const endOk = (r) => !r.end_at || new Date(r.end_at) >= new Date(r.remind_at);
  const rem = async (id) => (await db.from('reminders').select('*').eq('id', id).single()).data;
  assert(endOk(await rem(d3.bill_reminder.id)), 'dispatch paid-claim keeps end_at >= remind_at');
  const e1 = await mkBill({ description: 'Chain', log_on_paid: false });
  const past = new Date(Date.now() - 3600000).toISOString();
  await db.from('reminders').update({ remind_at: past, end_at: new Date(Date.now() - 3600000 + 86400000).toISOString(), next_fire_at: new Date(Date.now() - 60000).toISOString(), fire_count: 0, importance: 2 }).eq('id', e1.bill_reminder.id);
  let chainOk = true;
  for (let i = 0; i < 8; i++) {
    const row = await rem(e1.bill_reminder.id);
    if (!row.next_fire_at) break;
    await db.from('reminders').update({ next_fire_at: new Date(Date.now() - 60000).toISOString() }).eq('id', row.id);
    await dispatchDueReminders({ ids: [row.id] });
    chainOk = chainOk && endOk(await rem(row.id));
  }
  assert(chainOk && endOk(await rem(e1.bill_reminder.id)), 'bill reminder run through its follow-up chain: end_at >= remind_at throughout');
  const editEv = (await post(`/reminders/${U}`, { title: 'Weekly', kind: 'event', repeat: 'weekly', remind_at: new Date(Date.now() - 20 * 86400000).toISOString(), end_at: new Date(Date.now() - 20 * 86400000 + 3600000).toISOString() })).body.reminder;
  assert(editEv && endOk(editEv), 'creating a past-dated repeating event keeps end_at >= remind_at');
  const ed = await api(`/reminders/${U}/${editEv.id}`, { method: 'PUT', body: JSON.stringify({ title: 'Weekly 2', remind_at: new Date(Date.now() - 30 * 86400000).toISOString() }) });
  assert(ed.status === 200 && endOk(ed.body.reminder), `editing a past-dated repeating event works (got ${ed.status})`);
  const edBill = await api(`/reminders/${U}/${e1.bill_reminder.id}`, { method: 'PUT', body: JSON.stringify({ importance: 1 }) });
  assert(edBill.status === 200, 'editing a bill reminder\'s own fields still works');

  // concurrent paid -> one expense
  const cc = await mkBill({ description: 'Concurrent', log_on_paid: true, from_account_id: acct.id });
  const [c1, c2] = await Promise.all([bills.markBillPaid(U, cc.recurring.id, { channel: 'liff' }), bills.markBillPaid(U, cc.recurring.id, { channel: 'liff' })]);
  const txs = (await db.from('transactions').select('id').eq('line_user_id', U).eq('description', 'Concurrent')).data;
  assert(txs.length === 1 && [c1, c2].filter((x) => x.already).length === 1, `two concurrent markBillPaid log one expense (got ${txs.length})`);

  // undo restores the reminder; a foreign transaction is refused
  const ur = await mkBill({ description: 'UndoMe', log_on_paid: true, from_account_id: acct.id });
  const dueMid = new Date(`${today}T00:00:00+07:00`);
  await db.from('reminders').update({ remind_at: dueMid.toISOString(), end_at: new Date(dueMid.getTime() + 86400000).toISOString(), next_fire_at: new Date(Date.now() + 3600000).toISOString() }).eq('id', ur.bill_reminder.id); // this month's occurrence, still open
  const before = await rem(ur.bill_reminder.id);
  const pd = await api(`/recurring/${U}/${ur.recurring.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: true }) });
  const moved = await rem(ur.bill_reminder.id);
  assert(pd.body.restore && new Date(moved.remind_at) > new Date(before.remind_at), 'paid returns restore info and moves the reminder on');
  const other = (await db.from('transactions').insert({ line_user_id: U, amount: 1, type: 'expense', description: 'Unrelated', transaction_date: new Date().toISOString(), category_id: cat.id }).select('id').single()).data;
  const bad = await api(`/recurring/${U}/${ur.recurring.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: false, transaction_id: other.id }) });
  assert(bad.status === 400 && (await db.from('transactions').select('id').eq('id', other.id)).data.length === 1, 'undo refuses an unrelated transaction id and deletes nothing');
  const un = await api(`/recurring/${U}/${ur.recurring.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid: false, transaction_id: pd.body.transaction_id, restore: pd.body.restore }) });
  const back = await rem(ur.bill_reminder.id);
  assert(un.status === 200 && back.remind_at === before.remind_at && back.status === 'open' && endOk(back) && (await db.from('transactions').select('id').eq('id', pd.body.transaction_id)).data.length === 0, 'undo puts the reminder back and deletes the bill\'s own expense');

  // REST can't make bills
  const rb = await post(`/reminders/${U}`, { title: 'Fake bill', kind: 'bill', remind_at: new Date(Date.now() + 3600000).toISOString(), recurring_id: ur.recurring.id });
  const rb2 = await post(`/reminders/${U}`, { title: 'Linked', remind_at: new Date(Date.now() + 3600000).toISOString(), recurring_id: ur.recurring.id });
  const plainR = (await post(`/reminders/${U}`, { title: 'Plain', remind_at: new Date(Date.now() + 3600000).toISOString() })).body.reminder;
  const rb3 = await api(`/reminders/${U}/${plainR.id}`, { method: 'PUT', body: JSON.stringify({ kind: 'bill' }) });
  const rb4 = await api(`/reminders/${U}/${plainR.id}`, { method: 'PUT', body: JSON.stringify({ recurring_id: ur.recurring.id }) });
  assert([rb, rb2, rb3, rb4].every((x) => x.status === 400 && /Bills are created/.test(x.body.error)), 'REST POST/PUT cannot set recurring_id or kind bill (400)');

  // pay-window job: another user's reminder linked to my rule id does not count
  await db.from('users').upsert({ line_user_id: U2, display_name: 'B' });
  await db.from('reminders').insert({ line_user_id: U2, title: 'x', kind: 'bill', recurring_id: rent.id, repeat: 'none', remind_at: new Date(Date.now() + 86400000).toISOString(), importance: 0, list_name: 'x' }).then(() => {}, () => {});
  pushed.length = 0;
  await sendPayWindowReminders({ lineUserId: U, now: at('2026-11-01') });
  assert(pushed.some((p) => /Rent/.test(p.text)), "another user's bill reminder does not suppress my due push");

  await cleanup();
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e); await cleanup(); process.exit(1); });
