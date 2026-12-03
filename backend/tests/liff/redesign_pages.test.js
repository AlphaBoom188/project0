// Redesign pages (MUEK_REDESIGN_HANDOFF.md 2.3-2.10) on the QA seed: Account
// rows and "Hide amounts on open", the summary bar on Budgets, Tasks' + menu,
// the Allocate sheet (or its migration notice), Home's quick add with the
// "How I read this" rows, search, alerts, and the offline bar.
const { BASE, BACKEND, OUTPUT } = require('../lib');
const { chromium } = require('playwright-core');
const { execFileSync } = require('child_process');
const path = require('path');

require('fs').mkdirSync(OUTPUT, { recursive: true });
const U = `test_rdp_${Date.now().toString(36)}`;
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const seed = (...extra) => execFileSync(process.execPath, [path.join(BACKEND, 'scripts/qa-seed.js'), '--user', U, '--base', BASE, ...extra], { stdio: 'ignore', timeout: 360000 });

(async () => {
  seed();
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://static.line-scdn.net/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow() {}, isApiAvailable: () => false, getIDToken: () => null,
    getProfile: async () => ({ userId: '${U}', displayName: 'Redesign Pages', pictureUrl: '' }) };` }));
  await page.goto(`${BASE}/liff/`);
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });

  // --- Home: dock, quick add, search, alerts ---
  assert(await page.isVisible('#home-dock') && await page.isVisible('#fab-add'), 'Home: the quick-add dock with the round +');
  await page.click('#quick-add-open');
  await page.fill('#quick-add-text', 'coffee 60');
  await page.waitForSelector('#quick-add-trace:not([hidden])', { timeout: 10000 }).catch(() => {});
  const rows = await page.$$eval('#quick-add-rows .row', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
  assert(rows.length === 5 && rows[0].includes('Expense') && rows[1].includes('฿60') && rows[2].includes('Food'), `How I read this: type, amount, category, date, account (got ${JSON.stringify(rows)})`);
  await page.click('#quick-add-save');
  await page.waitForFunction(() => (document.querySelector('#toast .toast-title')?.textContent || '').startsWith('Saved ฿60'), null, { timeout: 10000 }).catch(() => {});
  assert((await page.textContent('#toast .toast-title')).startsWith('Saved ฿60') && await page.isVisible('#toast .toast-undo'), 'Save: the Saved toast with Undo');
  await page.click('#home-search');
  await page.fill('#search-everything', 'coffee');
  await page.waitForSelector('#search-results .search-group', { timeout: 10000 }).catch(() => {});
  assert((await page.textContent('#search-results')).toLowerCase().includes('coffee'), 'Search everything finds the entry');
  await page.click('#search-modal .sheet-close'); // board: the sheet's close circle (no Close button)
  await page.click('#home-alerts');
  await page.waitForFunction(() => !document.querySelector('#alerts-list .skeleton'), null, { timeout: 10000 }).catch(() => {});
  assert(await page.isVisible('#alerts-modal') && ((await page.$$('#alerts-list [data-alert]')).length > 0 || await page.isVisible('#alerts-empty')), 'Alerts sheet lists what needs you (or says nothing does)');
  await page.click('#alerts-modal .sheet-close');

  // --- Summary bar on Budgets ---
  await page.evaluate(() => switchTab('budgets'));
  await page.waitForSelector('#summary-dock:not([hidden])', { timeout: 10000 }).catch(() => {});
  assert(await page.isVisible('#summary-dock') && (await page.textContent('#summary-dock-label')) === 'Next bill', `Budgets: the summary bar shows the next bill (got "${await page.textContent('#summary-dock-label')}")`);
  await page.evaluate(() => switchTab('more'));
  assert(await page.isHidden('#summary-dock') && await page.isHidden('#home-dock'), 'Account: no bars');

  // --- Account rows ---
  const titles = await page.$$eval('#tab-more .row .row-title, #tab-more .toggle-row > span', (n) => n.map((x) => x.childNodes[0].textContent.trim()));
  for (const t of ['Accounts and cards', 'Billing cycle', 'Payment details', 'Import or export', 'LINE groups', 'Google Calendar', 'Export email', 'Appearance', 'Hide amounts on open', 'Notifications', 'Chat commands', 'Privacy', 'Download my data']) assert(titles.includes(t), `Account row: ${t}`);
  await page.click('#more-appearance');
  assert(await page.isVisible('#tab-settings') && await page.isVisible('#theme-option-dark') && (await page.textContent('#settings-title')) === 'Appearance' && await page.isHidden('#setting-notifications'), 'Appearance opens its own page: the mode choice only');
  await page.evaluate(() => switchTab('more'));
  await page.check('#setting-hide-on-open');
  await page.reload();
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  await page.waitForTimeout(2500);
  assert(!(await page.evaluate(() => /฿\d/.test(document.getElementById('tab-home').innerText))), 'Hide amounts on open: the next visit starts masked');
  await page.evaluate(() => { localStorage.setItem('hideOnOpen', '0'); setAmountsHidden(false); });

  // --- Tasks + menu ---
  await page.evaluate(() => switchTab('tasks'));
  await page.click('#fab-add');
  const opts = await page.$$eval('#tasks-fab-menu .tv-fab-item', (n) => n.map((x) => x.textContent.trim()));
  assert(JSON.stringify(opts) === JSON.stringify(['Note', 'Bill to pay', 'To-do', 'Reminder']), `Tasks +: Note, Bill to pay, To-do, Reminder (got ${opts})`);
  await page.click('#tasks-fab-menu [data-tv-add="bill"]');
  assert(await page.isVisible('#task-modal') && (await page.inputValue('#task-title')) === 'Pay ', 'Bill to pay opens the reminder sheet with "Pay "');
  await page.keyboard.press('Escape');

  // --- Allocate ---
  await page.evaluate(() => switchTab('transactions'));
  await page.click('#fab-add');
  await page.click('[data-add="allocate"]');
  await page.waitForSelector('#allocate-modal:not([hidden])', { timeout: 10000 });
  await page.waitForTimeout(1500);
  const notice = await page.isVisible('#alloc-error');
  if (notice) {
    assert(/migration 028/.test(await page.textContent('#alloc-error')), 'Allocate before migration 028: a clear notice');
  } else {
    await page.fill('#alloc-total', '200');
    const inputs = await page.$$('#alloc-rows [data-alloc-key]');
    await inputs[0].fill('150');
    await page.waitForTimeout(200);
    const foot = { stays: await page.textContent('#alloc-stays'), move: await page.textContent('#alloc-move'), sum: await page.textContent('#alloc-sum') };
    assert(foot.stays.startsWith('฿50 stays in') && foot.move === 'Move ฿150 to 1 place', `Allocate: 200 -> 150 leaves ฿50; the button says what moves (got ${JSON.stringify(foot)})`);
    await inputs[0].fill('250');
    await page.waitForTimeout(200);
    assert(await page.isDisabled('#alloc-move') && /more than the amount/.test(await page.textContent('#alloc-stays')), 'over the amount: blocked with a red line');
  }
  await page.screenshot({ path: `${OUTPUT}/redesign_allocate.png` });
  await page.click('#alloc-cancel');

  // --- Offline bar ---
  await ctx.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  assert(await page.isVisible('#offline-bar'), 'offline: the bar at the top');
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  assert(await page.isHidden('#offline-bar'), 'back online: the bar goes');

  assert(errors.length === 0, `no page JS errors (got ${JSON.stringify(errors)})`);
  await browser.close();
  seed('--reset');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e.message.split('\n')[0]); try { seed('--reset'); } catch { /* ignore */ } process.exit(1); });
