// v6 two-layer actions (liff-app/actions.js) on the synthetic QA seed
// (scripts/qa-seed.js): + menu, Scan, Split, budget sheet (Home and Money),
// entry page (edit in place, Add again, Delete with Undo), and + on Tasks.
const { BASE, BACKEND, OUTPUT } = require('../lib');
const { chromium } = require('playwright-core');
const { execFileSync } = require('child_process');
const path = require('path');

require('fs').mkdirSync(OUTPUT, { recursive: true });
const U = `test_2l_${Date.now().toString(36)}`;
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const seed = (...extra) => execFileSync(process.execPath, [path.join(BACKEND, 'scripts/qa-seed.js'), '--user', U, '--base', BASE, ...extra], { stdio: 'ignore', timeout: 360000 });
const { createClient } = require('@supabase/supabase-js');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
// Exact count straight from the table (the list endpoint pages at 50).
const countEntries = async () => (await db.from('transactions').select('id', { count: 'exact', head: true }).eq('line_user_id', U)).count;
const amounts = async () => ((await db.from('transactions').select('amount').eq('line_user_id', U)).data || []).map((t) => Number(t.amount));

(async () => {
  seed();
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://static.line-scdn.net/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow() {}, isApiAvailable: () => false, getIDToken: () => null,
    getProfile: async () => ({ userId: '${U}', displayName: 'Two Layer', pictureUrl: '' }) };` }));
  await page.goto(`${BASE}/liff/`);
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  const visible = (sel) => page.isVisible(sel);
  const toastTitle = () => page.textContent('#toast .toast-title').catch(() => '');
  const waitToast = (title) => page.waitForFunction((t) => (document.querySelector('#toast .toast-title')?.textContent || '').includes(t), title, { timeout: 15000 }).then(() => true, () => false);
  const options = () => page.$$eval('#action-sheet-list .row-title', (n) => n.map((x) => x.textContent));

  // --- 1. + on Home: the menu, then Expense ---
  await page.click('#fab-add');
  assert(await visible('#add-menu-modal') && (await page.$$('#add-menu-modal [data-add]')).length === 7, '+ on Home opens "What do you want to add?" with 6 choices');
  assert((await page.getAttribute('#fab-add', 'aria-label')) === 'Add' && [48, 60].includes(await page.evaluate(() => document.getElementById('fab-add').getBoundingClientRect().width)), 'the + is a round button (48px in the Home dock, 60px elsewhere) labelled "Add"');
  await page.screenshot({ path: `${OUTPUT}/two_layer_add_menu.png` });
  await page.click('[data-add="expense"]');
  await page.waitForSelector('#add-expense-modal:not([hidden])');
  assert((await page.getAttribute('[data-entry-type="expense"]', 'aria-selected')) === 'true' && await page.isHidden('#add-menu-modal'), 'Expense opens Add entry with Expense selected');
  await page.click('#cancel-add-expense');
  await page.click('#fab-add');
  await page.click('[data-add="income"]');
  await page.waitForSelector('#add-expense-modal:not([hidden])');
  assert((await page.getAttribute('[data-entry-type="income"]', 'aria-selected')) === 'true', 'Income opens Add entry with Income selected');
  await page.click('#cancel-add-expense');

  // --- 2. Scan: 4 options ---
  await page.click('#home-scan');
  const scan = await page.$$eval('#scan-choice-modal .row-title', (n) => n.map((x) => x.textContent));
  assert(JSON.stringify(scan) === JSON.stringify(['Take a photo', 'Choose from photos', 'Several slips at once', 'Bank statement PDF']), `Scan offers 4 options (got ${JSON.stringify(scan)})`);
  const rowH = await page.$$eval('#scan-choice-modal .row', (n) => Math.min(...n.map((x) => x.getBoundingClientRect().height)));
  assert(rowH >= 64, `option rows are 64px (got ${rowH})`);
  await page.click('#scan-choice-cancel');

  // --- 4. Split a bill: in a LINE group, to friends in a chat, then the 3 link modes ---
  await page.click('#add-bill-button');
  assert(JSON.stringify(await options()) === JSON.stringify(['In a LINE group', 'Send to friends in a chat', 'Split equally', 'Scan the items', 'Custom amounts']), `Split offers group / chat / equal / scan items / custom (got ${JSON.stringify(await options())})`);
  await page.click('#action-sheet-list .row >> nth=4');
  await page.waitForSelector('#bill-modal:not([hidden])');
  assert(await page.evaluate(() => document.getElementById('bill-split-custom').classList.contains('active')), 'Custom amounts opens the bill form in custom mode');
  await page.click('#bill-modal .sheet-close');

  // --- 5. Budget sheet from Home, See entries filters History ---
  await page.waitForSelector('#home-watch-list [data-budget-sheet]', { timeout: 15000 });
  const watchName = await page.textContent('#home-watch-list [data-budget-sheet] .watch-name');
  const catId = await page.getAttribute('#home-watch-list [data-budget-sheet]', 'data-budget-sheet');
  await page.click('#home-watch-list [data-budget-sheet]');
  await page.waitForSelector('#action-sheet:not([hidden])');
  const summary = await page.textContent('#action-sheet-summary');
  assert((await page.textContent('#action-sheet-title')) === watchName && /(Monthly|Weekly|Daily|Yearly) budget · /.test(summary) && /฿[\d,]+ of ฿[\d,]+/.test(summary) && summary.includes('To stay on track') && summary.includes('Entries this cycle'), `budget sheet: name, "Monthly budget · dates", "฿X of ฿Y", Left / To stay on track / Entries (got ${JSON.stringify(summary.trim().slice(0, 80))})`);
  assert(JSON.stringify(await options()) === JSON.stringify(['Edit limit', 'See entries', 'Alert me at 80%']), `budget sheet: Edit limit, See entries, Alert me at 80% (got ${JSON.stringify(await options())})`);
  assert(/Off: alerts only when the budget is used up/.test(await page.textContent('#action-sheet-list')) && !(await page.$('#action-sheet-list .row.is-checked')), 'Alert me at 80% starts off');
  await page.screenshot({ path: `${OUTPUT}/two_layer_budget_sheet.png` });
  await page.click('#action-sheet-list .row >> nth=1');
  await page.waitForFunction(() => !document.getElementById('tab-transactions').hidden, null, { timeout: 10000 });
  await page.waitForTimeout(2500);
  const filtered = await page.evaluate(() => document.getElementById('txn-filter-category').value);
  const cats = await page.$$eval('#tab-transactions .transaction-category', (n) => [...new Set(n.map((x) => x.textContent))]);
  assert(filtered === catId && cats.length <= 1, `See entries opens History filtered to that category (got ${filtered}, ${JSON.stringify(cats)})`);
  await page.evaluate(() => setTxnTools(true)); // History tools sit behind the search button (final boards)
  await page.selectOption('#txn-filter-category', '');
  await page.waitForTimeout(2000);

  // --- 6. Entry page (redesign 2.5): edit in place, Add again, Delete + Undo ---
  const firstRow = '#tab-transactions .transaction-row[role="button"] >> nth=0';
  await page.waitForSelector(firstRow, { timeout: 15000 });
  const before = await countEntries();
  const expenseIdx = await page.$$eval('#tab-transactions .transaction-row[role="button"]', (rows) => rows.findIndex((r) => r.querySelector('.transaction-amount.expense')));
  const row = `#tab-transactions .transaction-row[role="button"] >> nth=${expenseIdx}`;
  await page.click(row);
  await page.waitForSelector('#entry-page:not([hidden])');
  await page.waitForSelector('#entry-page-cats .chip', { timeout: 10000 });
  const oldAmount = Number(await page.inputValue('#entry-page-amount'));
  assert(oldAmount > 0 && await page.isDisabled('#entry-page-save'), 'an expense row opens the entry page; Save changes waits for a change');
  assert(await page.isVisible('#entry-page-split') && await page.isVisible('#entry-page-repeat') && await page.isVisible('#entry-page-again') && await page.isVisible('#entry-page-delete'), 'Split with a LINE group, Repeat every month, Add again, Delete');
  await page.screenshot({ path: `${OUTPUT}/two_layer_entry_page.png` });
  await page.fill('#entry-page-amount', String(oldAmount + 1));
  assert(!(await page.isDisabled('#entry-page-save')), 'a change enables Save changes');
  await page.click('#entry-page-save');
  assert(await waitToast('Changes saved') && await visible('#toast .toast-undo'), `Save changes saves with PUT, toast with Undo (toast: ${await toastTitle()})`);
  assert(await countEntries() === before && (await amounts()).includes(oldAmount + 1), 'the edit changed the amount, no new entry');
  await page.waitForTimeout(1500);

  await page.click(row);
  await page.waitForSelector('#entry-page:not([hidden])');
  await page.click('#entry-page-again');
  assert(await page.waitForFunction(() => /^Saved ฿|budget/i.test(document.querySelector('#toast .toast-title')?.textContent || ''), null, { timeout: 15000 }).then(() => true, () => false), 'Add again saves a copy with a toast');
  const afterAgain = await countEntries();
  assert(afterAgain === before + 1, `Add again adds one entry (${before} -> ${afterAgain})`);
  await page.waitForTimeout(1500);

  // The copy is dated today and may sit above a transfer: find an expense row again.
  const idx2 = await page.$$eval('#tab-transactions .transaction-row[role="button"]', (rows) => rows.findIndex((r) => r.querySelector('.transaction-amount.expense')));
  await page.click(`#tab-transactions .transaction-row[role="button"] >> nth=${idx2}`);
  await page.waitForSelector('#entry-page:not([hidden])');
  await page.click('#entry-page-delete');
  assert(await waitToast('Entry deleted') && await visible('#toast .toast-undo'), 'Delete shows "Entry deleted" with Undo');
  assert(await countEntries() === before, 'Delete removed it');
  await page.click('#toast .toast-undo');
  assert(await waitToast('Entry restored'), 'Undo restores it');
  assert(await countEntries() === before + 1, 'and the entry is back');

  // --- Money category row opens the budget sheet ---
  await page.evaluate(() => switchTab('budgets'));
  await page.waitForSelector('#categories-list .category-row', { timeout: 15000 });
  await page.click('#categories-list .category-row >> nth=0');
  assert(await visible('#action-sheet') && (await options())[1] === 'See entries', 'a Money category row opens its budget sheet');
  await page.click('#action-sheet-cancel');

  // --- + on Tasks: its own choices (Reminder first), never the money menu ---
  await page.evaluate(() => switchTab('tasks'));
  await page.click('#fab-add');
  await page.waitForSelector('#tasks-add:not([hidden]) .ta-sheet');
  const kinds = await page.$$eval('#tasks-add [data-add-type]', (n) => n.map((x) => x.textContent.trim()));
  assert(kinds.join() === 'Event,Reminder,To-do,Bill,Note' && await page.isHidden('#add-menu-modal'), `+ on Tasks opens the add sheet with its type switch (got ${kinds})`);
  await page.click('#tasks-add [data-add-type="reminder"]');
  assert(await page.isVisible('#ta-rem-date') && await page.isVisible('#ta-title'), 'Reminder shows its date and time fields');

  assert(errors.length === 0, `no page JS errors (got ${JSON.stringify(errors)})`);
  await browser.close();
  seed('--reset');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e.message.split('\n')[0]); try { seed('--reset'); } catch {} process.exit(1); });
