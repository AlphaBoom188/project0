// The Tasks add sheet (liff-app/tasksadd.js, Round 2 boards 3 to 6): one save
// per type (Event, Reminder, To-do, Bill with a list name and "log when paid",
// Note), the dashed placeholder and prefilled start from a tap on an empty
// slot, the height step per type, no Google switch, the pre-039 notice and the
// Paid toast with Undo.
const { BASE, OUTPUT } = require('../lib');
const { chromium } = require('playwright-core');
const { createClient } = require('@supabase/supabase-js');

require('fs').mkdirSync(OUTPUT, { recursive: true });
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const U = `test_taskadd_${Date.now()}`;
const OFFSET = 7 * 3600000;
const bkkYmd = (d) => new Date(d.getTime() + OFFSET).toISOString().slice(0, 10);
const plus = (ymd, n) => bkkYmd(new Date(new Date(`${ymd}T12:00:00+07:00`).getTime() + n * 86400000));
const at = (ymd, hm) => new Date(`${ymd}T${hm}:00+07:00`).toISOString();
const today = bkkYmd(new Date());
const day10 = plus(today, 10);

(async () => {
  await db.from('users').insert({ line_user_id: U, display_name: 'Task Add Test' });
  await db.from('categories').insert({ line_user_id: U, name: 'Bills', type: 'expense' });
  const { data: acc } = await db.from('accounts').insert({ line_user_id: U, account_name: 'KBank test', account_type: 'bank', balance: 20000 }).select().single();
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('https://static.line-scdn.net/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow(o) { window.__opened = o; }, getIDToken: () => null, getProfile: async () => ({ userId: '${U}', displayName: 'Task Add Test', pictureUrl: '' }) };` }));
    await page.goto(`${BASE}/liff/`);
    await page.waitForSelector('#app:not([hidden])', { timeout: 15000 });
    await page.click('.nav-tab[data-tab="tasks"]');
    await page.waitForSelector('#tasks-weekview:not([hidden]) .tv-grid', { timeout: 15000 });
    const sheetTop = () => page.$eval('#tasks-add .ta-sheet', (n) => Math.round(n.getBoundingClientRect().top));
    const post = (re, method = 'POST') => page.waitForResponse((r) => re.test(r.url()) && r.request().method() === method);
    const row = async (table, col, val) => (await db.from(table).select('*').eq('line_user_id', U).eq(col, val).maybeSingle()).data;

    // --- The + opens the sheet on Event; no Google switch; chips; heights ---
    assert(await page.$('#tasks-fab-menu') === null, 'the old speed dial is gone');
    await page.click('#fab-add');
    await page.waitForSelector('#tasks-add:not([hidden]) .ta-sheet[data-type="event"]');
    const chips = await page.$$eval('#tasks-add [data-add-type]', (n) => n.map((x) => x.textContent.trim()));
    assert(chips.join() === 'Event,Reminder,To-do,Bill,Note', `type switch: ${chips}`);
    assert((await page.getAttribute('[data-add-type="event"]', 'aria-selected')) === 'true', 'the + on the calendar opens on Event');
    assert(!(await page.textContent('#tasks-add')).includes('Google'), 'no "Also add to Google Calendar" switch');
    assert(!(await page.textContent('#tasks-add')).toLowerCase().includes('location'), 'no location field');
    const tops = {};
    for (const [k, want] of [['event', 40], ['bill', 120], ['reminder', 236], ['todo', 452], ['note', 452]]) {
      await page.click(`[data-add-type="${k}"]`);
      tops[k] = await sheetTop();
      assert(tops[k] === want, `${k} sheet top is ${want}px (got ${tops[k]})`);
    }
    const minH = await page.$$eval('#tasks-add .ta-chip, #tasks-add .ta-round, #tasks-add .ta-save', (n) => Math.min(...n.map((x) => x.getBoundingClientRect().height)));
    assert(minH >= 44, `chips and buttons are at least 44px (got ${minH})`);

    // --- Event ---
    await page.click('[data-add-type="event"]');
    await page.fill('#ta-title', 'Lunch with Ann');
    await page.fill('#ta-start-date', day10);
    await page.fill('#ta-start-time', '12:00');
    assert((await page.inputValue('#ta-end-time')) === '13:00', 'the end follows the start by an hour');
    assert((await page.textContent('#tasks-add')).includes('10 minutes before'), 'alert defaults to 10 minutes before');
    await page.click('[data-ta-pick="list"]');
    await page.fill('#ta-newlist', 'Friends');
    await page.click('[data-ta-newlist]');
    await Promise.all([post(new RegExp(`/reminders/${U}$`)), page.click('#ta-save')]);
    await page.waitForSelector('#tasks-add', { state: 'hidden' });
    const ev = await row('reminders', 'title', 'Lunch with Ann');
    assert(ev && ev.kind === 'event' && ev.remind_at && new Date(ev.remind_at).toISOString() === at(day10, '12:00') && new Date(ev.end_at).toISOString() === at(day10, '13:00') && ev.alert_minutes === 10 && ev.list_name === 'Friends' && !ev.all_day, 'event saved: 12:00 to 13:00, alert 10, list Friends');

    // --- Reminder ---
    await page.click('#fab-add');
    await page.click('[data-add-type="reminder"]');
    await page.fill('#ta-title', 'Call the bank');
    await page.fill('#ta-rem-date', day10);
    await page.fill('#ta-rem-time', '09:00');
    await page.click('[data-ta-level="2"]');
    assert((await page.textContent('#ta-level-hint')).includes('+15, +45, +90 and +180'), 'Urgent shows its follow-up line');
    await Promise.all([post(new RegExp(`/reminders/${U}$`)), page.click('#ta-save')]);
    await page.waitForSelector('#tasks-add', { state: 'hidden' });
    const rem = await row('reminders', 'title', 'Call the bank');
    assert(rem && rem.kind === 'reminder' && rem.importance === 2 && new Date(rem.remind_at).toISOString() === at(day10, '09:00') && rem.list_name === 'Personal', 'reminder saved: Urgent, 09:00, list Personal');

    // --- To-do ---
    await page.click('#fab-add');
    await page.click('[data-add-type="todo"]');
    await page.fill('#ta-title', 'Buy a phone charger');
    await page.fill('#ta-details', 'USB-C');
    await Promise.all([post(new RegExp(`/reminders/${U}$`)), page.click('#ta-save')]);
    await page.waitForSelector('#tasks-add', { state: 'hidden' });
    const todo = await row('reminders', 'title', 'Buy a phone charger');
    assert(todo && todo.kind === 'todo' && !todo.remind_at && todo.details === 'USB-C', 'to-do saved with no day');

    // --- Note ---
    await page.click('#fab-add');
    await page.click('[data-add-type="note"]');
    await page.fill('#ta-note', 'Wifi is on the fridge');
    await Promise.all([post(new RegExp(`/notes/${U}$`)), page.click('#ta-save')]);
    await page.waitForSelector('#tasks-add', { state: 'hidden' });
    assert(!!(await row('notes', 'body', 'Wifi is on the fridge')), 'note saved to /notes');

    // --- Bill: amount, due date, pay from, log when paid, a list ---
    await page.click('#fab-add');
    await page.click('[data-add-type="bill"]');
    await page.waitForSelector('[data-ta-pick="account"]');
    await page.fill('#ta-title', 'Room rent');
    await page.fill('#ta-amount', '8000');
    await page.fill('#ta-due-date', day10);
    assert((await page.textContent('#tasks-add')).includes('09:00 on the day · Important'), 'bill alert defaults to 09:00 on the day, Important');
    await page.click('[data-ta-pick="account"]');
    await page.click(`[data-ta-val="${acc.id}"]`);
    await page.click('#ta-logpaid');
    await page.click('[data-ta-pick="list"]');
    await page.click('[data-ta-val="Work"]');
    await Promise.all([post(new RegExp(`/recurring/${U}$`)), page.click('#ta-save')]);
    await page.waitForSelector('#tasks-add', { state: 'hidden' });
    const bill = await row('recurring_transactions', 'description', 'Room rent');
    assert(bill && Number(bill.amount) === 8000 && bill.log_on_paid === true && bill.from_account_id === acc.id && bill.next_run_date.slice(0, 10) === day10, 'bill saved: amount, due, log_on_paid, pay-from');
    const linked = (await db.from('reminders').select('*').eq('line_user_id', U).eq('recurring_id', bill.id)).data || [];
    assert(linked.length === 1 && linked[0].kind === 'bill' && linked[0].importance === 1 && linked[0].list_name === 'Work', 'the linked bill alert exists, Important, same list');

    // --- Slot tap: dashed placeholder and a prefilled start ---
    await page.evaluate(() => { tv.view = 'week'; tv.mode = 'cal'; tasks.selected = bangkokYmd(); renderTasksView(); });
    await page.waitForSelector('.tv-cols');
    const slot = await page.evaluate(() => {
      const cols = document.querySelector('.tv-cols');
      const grid = document.querySelector('.tv-grid');
      const r = cols.getBoundingClientRect();
      const g = grid.getBoundingClientRect();
      window.scrollTo(0, window.scrollY + g.top + TV_TOP + 15 * TV_PX - 300);
      const g2 = grid.getBoundingClientRect();
      const ds = tvDays();
      return { x: r.left + (r.width * 3.5) / 7, y: g2.top + TV_TOP + 15 * TV_PX + 20, ymd: ds[3] };
    });
    await page.mouse.click(slot.x, slot.y);
    await page.waitForSelector('#tasks-add:not([hidden]) .ta-sheet[data-type="event"]');
    const ph = await page.$eval('.tv-slot-ph', (n) => { const s = getComputedStyle(n); return { dashed: s.borderTopStyle, h: Math.round(n.getBoundingClientRect().height) }; });
    assert(ph.dashed === 'dashed' && ph.h === 52, `a dashed one-hour placeholder is drawn (got ${JSON.stringify(ph)})`);
    assert((await page.inputValue('#ta-start-date')) === slot.ymd && (await page.inputValue('#ta-start-time')) === '15:00' && (await page.inputValue('#ta-end-time')) === '16:00', `Event opens at that start (${slot.ymd} 15:00 to 16:00)`);
    await page.click('.ta-round[data-ta-close]');
    assert(!(await page.$('.tv-slot-ph')), 'the placeholder goes when the sheet closes');

    // --- Paid toast with Undo (a bill due today, so it is in this pay period) ---
    const mk = await fetch(`${BASE}/api/recurring/${U}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount: 450, description: 'Water bill', due_date: today, log_on_paid: true, from_account_id: acc.id }) });
    assert(mk.status === 201, `a bill due today is created (got ${mk.status})`);
    await page.evaluate(() => { tasks.selected = null; getCache.clear(); tv.moneyFor = null; });
    await page.evaluate((d) => selectDay(d), today);
    await page.waitForFunction(() => [...tv.items.values()].some((x) => x.kind === 'bill' && x.title === 'Water bill'), null, { timeout: 10000 });
    await page.evaluate(() => openTvDetail([...tv.items.values()].find((x) => x.kind === 'bill' && x.title === 'Water bill')));
    await page.waitForSelector('#tasks-detail:not([hidden])');
    assert(await page.isVisible('#tasks-detail [aria-label="Edit"]'), 'a bill has Edit on its page');
    await Promise.all([page.waitForResponse((r) => /\/paid$/.test(r.url()) && r.request().method() === 'PATCH'), page.click('[data-tv-act="paid"]')]);
    await page.waitForSelector('#toast .toast-undo');
    assert((await page.textContent('#toast')).includes('Paid: Water bill'), 'Paid shows a toast with Undo');
    const txCount = async () => (await db.from('transactions').select('id', { count: 'exact', head: true }).eq('line_user_id', U).eq('description', 'Water bill')).count;
    assert((await txCount()) === 1, 'the expense is logged when I tap Paid');
    await Promise.all([page.waitForResponse((r) => /\/paid$/.test(r.url()) && r.request().method() === 'PATCH'), page.click('#toast .toast-undo')]);
    await page.waitForTimeout(500);
    assert((await txCount()) === 0, 'Undo removes the logged expense');

    // --- Pre-039: the notice and a disabled Save on Event and Bill ---
    await page.route(new RegExp(`/api/reminders/${U}\\?`), async (route) => {
      const res = await route.fetch();
      const j = await res.json();
      await route.fulfill({ response: res, json: { ...j, tasks_v2: false, lists: [] } });
    });
    await page.evaluate(() => { getCache.clear(); });
    await page.evaluate(() => reloadTasks());
    await page.waitForFunction(() => !document.getElementById('tasks-v2-note').hidden, null, { timeout: 10000 });
    assert((await page.textContent('#tasks-v2-note')) === 'Events, lists and bills need a database update (migration 039). Reminders, to-dos and notes still work.', 'the Tasks band shows the migration 039 line');
    await page.click('#fab-add');
    assert((await page.textContent('#ta-v2-note')).includes('migration 039') && await page.isDisabled('#ta-save'), 'Event shows the line and Save is disabled');
    await page.click('[data-add-type="bill"]');
    assert((await page.textContent('#ta-v2-note')).includes('migration 039') && await page.isDisabled('#ta-save'), 'Bill shows the line and Save is disabled');
    await page.click('[data-add-type="reminder"]');
    assert(!(await page.$('[data-ta-pick="list"]')) && await page.isEnabled('#ta-save'), 'Reminder hides the List row and still saves');
    await page.click('[data-add-type="todo"]');
    assert(!(await page.$('#ta-todo-date')) && !(await page.$('[data-ta-pick="list"]')), 'To-do hides its day and the List row');
    await page.screenshot({ path: `${OUTPUT}/tasks_add_sheet.png` });
    assert(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await page.context().close();
  } finally {
    await browser.close();
    await db.from('users').delete().eq('line_user_id', U);
  }
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e); console.log('FAIL: crashed'); await db.from('users').delete().eq('line_user_id', U); process.exit(1); });
