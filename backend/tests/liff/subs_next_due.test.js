// LIFF: Budgets -> Subscriptions and bills (final boards): the Budgets preview,
// the page hero (a month / a year), Due in the next 7 days with labels and
// inline Mark paid, Repeating payments meta and price rises.
// The overview is stubbed so the labels don't depend on today's date.
const { BASE, OUTPUT, openTab } = require('../lib');
const fs = require('fs');
const { chromium } = require('playwright-core');

fs.mkdirSync(OUTPUT, { recursive: true });
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const U = `test_subsdue_${Date.now()}`;

const item = (o) => ({ tracked: false, auto: true, category: 'Bills', amount: o.next_amount, frequency: 'monthly', yearly: o.monthly * 12, increase: null, pay_window: false, account: null, ...o });
const base = {
  today: '2026-11-24', cycleEnd: '2026-12-01', increases: 1,
  monthlyTotal: 9719, yearlyTotal: 116628,
  items: [
    item({ id: 'w', description: 'Water', next_amount: 300, monthly: 300, next_due: '2026-11-10', days_until: -14, status: 'overdue', pay_window: true }),
    item({ id: 'g', description: 'Gym', next_amount: 1000, monthly: 1000, next_due: '2026-11-24', days_until: 0, status: 'due_soon', tracked: true, auto: false }),
    item({ id: 'n', description: 'Netflix', category: 'Fun', next_amount: 459, monthly: 419, next_due: '2026-11-27', days_until: 3, status: 'due_soon', increase: { from: 419, to: 459, date: '2026-10-27' }, account: { id: 'a', name: 'KBank', masked: 'xxx-x-x1234-x' } }),
    item({ id: 'r', description: 'Rent', next_amount: 8000, monthly: 8000, next_due: '2026-12-25', days_until: 31, status: 'paid', pay_window: true }),
  ],
  next: { id: 'w', description: 'Water', amount: 300, next_due: '2026-11-10', days_until: -14, status: 'overdue' },
  due_7d: { count: 3, total: 1759 },
  left_this_cycle: { count: 3, total: 1759 },
};
const paidWater = JSON.parse(JSON.stringify(base));
paidWater.items[0] = { ...paidWater.items[0], status: 'paid', next_due: '2026-12-10', days_until: 16 };
paidWater.items = [paidWater.items[1], paidWater.items[2], paidWater.items[0], paidWater.items[3]];
paidWater.next = { id: 'g', description: 'Gym', amount: 1000, next_due: '2026-11-24', days_until: 0, status: 'due_soon' };
paidWater.due_7d = { count: 2, total: 1459 };
paidWater.left_this_cycle = { count: 2, total: 1459 };

(async () => {
  await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ line_user_id: U, display_name: 'Subs due' }) });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('https://static.line-scdn.net/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow() {}, isApiAvailable: () => false,
      getProfile: async () => ({ userId: '${U}', displayName: 'Subs due', pictureUrl: '' }) };` }));
    let overview = base;
    const paidCalls = [];
    await page.route(`**/api/recurring/${U}/overview`, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(overview) }));
    await page.route(`**/api/recurring/${U}/*/paid`, (route) => {
      const body = JSON.parse(route.request().postData() || '{}');
      paidCalls.push(body.paid);
      overview = body.paid ? paidWater : base;
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });
    await page.goto(`${BASE}/liff/`);
    await page.waitForSelector('#app:not([hidden])', { timeout: 15000 });
    // Home: Bills due (board), tapping a row opens Budgets at Subscriptions & bills
    await page.waitForSelector('#home-bill:not([hidden])', { timeout: 15000 });
    const billRow = (await page.textContent('#home-bills-list [data-home-bill]')).replace(/\s+/g, ' ').trim();
    assert(billRow.includes('Water') && billRow.includes('Tue 10 Nov · Overdue 14 days') && billRow.includes('฿300') && /this week$/.test(await page.textContent('#home-bills-note')), `Home Bills due row (got "${billRow}")`);
    await page.click('#home-bills-list [data-home-bill]');
    // The Home row tap opens the Subscriptions and bills page (over Budgets); back to the preview.
    await page.waitForSelector('#subs-page:not([hidden])', { timeout: 15000 });
    assert(true, 'Home bill row opens the Subscriptions and bills page');
    await page.click('#subs-page-back');
    // Budgets: "Subscriptions and bills" preview, See all opens the page (final boards).
    await page.waitForSelector('#budget-bills:not([hidden]) .fin-row', { timeout: 15000 });
    const preview = await page.$$eval('#budget-bills .fin-row .row-title', (els) => els.map((e) => e.textContent));
    assert(preview.join(',') === 'Water,Gym,Netflix,Rent' && (await page.$$('#budget-bills .subs-mark-paid')).length === 0, `Budgets preview: next four by due date, no buttons (got ${preview})`);
    await page.click('#subs-see-all');
    await page.waitForSelector('#subs-page:not([hidden]) #subs-hero:not([hidden])', { timeout: 15000 });

    // page hero, from the API's own figures
    assert((await page.textContent('#subs-month')) === '฿9,719 a month' && (await page.textContent('#subs-total')) === '฿116,628 a year on 4 repeating payments', `hero (got ${await page.textContent('#subs-month')} / ${await page.textContent('#subs-total')})`);
    assert((await page.textContent('#subs-next')) === 'Water ฿300', 'next bill line for the dock');

    // Due in the next 7 days: overdue, today, in 3 days; Mark paid on unpaid pay-window rows
    const due = page.locator('#subs-due-list .fin-row');
    assert((await due.locator('.row-title').allTextContents()).join(',') === 'Water,Gym,Netflix', 'due list: overdue and the next 7 days');
    const water = page.locator('#subs-due-list .fin-row[data-subs-id="w"]');
    assert((await water.locator('[data-subs-due]').textContent()) === 'Tue 10 Nov · Overdue 14 days' && await water.locator('[data-subs-due]').evaluate((n) => n.classList.contains('amount-over')), 'overdue label, red');
    assert((await page.textContent('#subs-due-list .fin-row[data-subs-id="g"] [data-subs-due]')) === 'Tue 24 Nov · Today', 'today label');
    assert((await water.locator('.subs-mark-paid').count()) === 1 && (await page.locator('#subs-due-list .fin-row[data-subs-id="n"] .subs-mark-paid').count()) === 0, 'Mark paid only on unpaid pay-window rows');

    // Repeating payments: "Every 10th · Auto-logged", tracked, price rise
    const rows = page.locator('#subs-list .subs-row');
    assert((await rows.locator('.row-title').allTextContents()).join(',') === 'Water,Gym,Netflix,Rent', 'repeating payments in next-due order');
    assert((await page.textContent('.subs-row[data-subs-id="w"] .row-meta')) === 'Every 10th · Auto-logged' && (await page.textContent('.subs-row[data-subs-id="g"] .row-meta')).includes('Tracked'), 'meta: day of month, auto-logged or tracked');
    const nf = page.locator('.subs-row[data-subs-id="n"]');
    assert((await nf.locator('.fin-row-amt').textContent()) === '฿459' && await nf.locator('.fin-row-amt').evaluate((n) => n.classList.contains('is-up')) && (await nf.locator('.row-meta').textContent()).includes('up from ฿419'), 'price rise: next amount in accent, "up from"');
    const tapOk = await page.$$eval('#subs-page .subs-mark-paid, #subs-page-back, #add-recurring-button', (els) => els.every((e) => e.getBoundingClientRect().height >= 44));
    assert(tapOk, 'Mark paid, Back and Add are at least 44px tall');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'no horizontal overflow');

    // mark paid -> next bill updates; Undo reverts
    await water.locator('.subs-mark-paid').click();
    await page.waitForFunction(() => document.getElementById('subs-next').textContent === 'Gym ฿1,000', null, { timeout: 10000 }).catch(() => {});
    assert(paidCalls[0] === true && (await page.textContent('#subs-next')) === 'Gym ฿1,000', 'Mark paid: next bill updated');
    assert((await page.textContent('.toast')).includes('Marked paid'), 'toast');
    await page.screenshot({ path: `${OUTPUT}/subs_next_due.png`, fullPage: true });
    await page.click('.toast-undo');
    await page.waitForFunction(() => document.querySelector('#subs-due-list .fin-row[data-subs-id="w"]')?.dataset.status === 'overdue', null, { timeout: 10000 });
    assert(paidCalls[1] === false, 'Undo marks it unpaid again');

    // dark mode screenshot
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await page.screenshot({ path: `${OUTPUT}/subs_next_due_dark.png`, fullPage: true });
    assert(errors.length === 0, `no page errors (${errors.join('; ')})`);
  } finally {
    await browser.close();
    await fetch(`${BASE}/api/users/${U}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) });
  }
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); console.log('FAIL: crashed'); process.exit(1); });
