// Tasks v4 views (liff-app/tasksviews.js) on the QA seed: Schedule is the
// default (today first, to-dos under today, month banner), the view menu
// offers Schedule / Week / Month only, Week has 7 columns, an all-day row and
// timed blocks, Month has 42 cells and a tap opens Schedule at that date,
// the switch flips to the List and back, the choice survives a reload, and
// tapping a reminder opens its sheet.
const { BASE, BACKEND, OUTPUT } = require('../lib');
const { chromium } = require('playwright-core');
const { execFileSync } = require('child_process');
const path = require('path');

require('fs').mkdirSync(OUTPUT, { recursive: true });
const U = `test_tv_${Date.now().toString(36)}`;
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const seed = (...extra) => execFileSync(process.execPath, [path.join(BACKEND, 'scripts/qa-seed.js'), '--user', U, '--base', BASE, ...extra], { stdio: 'ignore', timeout: 360000 });

(async () => {
  seed();
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://static.line-scdn.net/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow() {}, isApiAvailable: () => false, getIDToken: () => null,
    getProfile: async () => ({ userId: '${U}', displayName: 'Tasks Views', pictureUrl: '' }) };` }));
  await page.goto(`${BASE}/liff/`);
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  await page.click('.nav-tab[data-tab="tasks"]');
  await page.waitForSelector('#tasks-schedule:not([hidden]) .tv-day', { timeout: 15000 });

  // --- Schedule (default) ---
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const bkk = new Date(Date.now() + 7 * 3600000);
  assert((await page.textContent('#tasks-month-title')).startsWith(months[bkk.getUTCMonth()]), 'header: the month as the title');
  assert(await page.isHidden('#tasks-listview') && await page.isVisible('#tasks-toolbar'), 'Schedule by default; the List is hidden');
  const first = await page.$eval('#tasks-schedule .tv-day', (d) => ({ today: d.classList.contains('is-today'), titles: [...d.querySelectorAll('.tv-title')].map((x) => x.textContent) }));
  assert(first.today && first.titles.includes('Renew the passport') && first.titles.includes('Buy a phone charger'), `today first, with the open to-dos (got ${JSON.stringify(first)})`);
  assert((await page.$$('#tasks-schedule .tv-month-banner')).length >= 1, 'a month banner');
  await page.screenshot({ path: `${OUTPUT}/tasks_schedule.png` });

  // --- View menu: Schedule / Week / Month only ---
  await page.click('#tasks-view-button');
  const opts = await page.$$eval('#action-sheet-list .row-title', (n) => n.map((x) => x.textContent));
  assert(JSON.stringify(opts) === JSON.stringify(['Schedule', 'Week', 'Month']), `views: Schedule, Week, Month (got ${opts})`);
  await page.click('#action-sheet-list .row:nth-child(2)');
  await page.waitForSelector('#tasks-weekview:not([hidden]) .tv-week-grid');
  const week = await page.evaluate(() => ({ heads: document.querySelectorAll('.tv-col-head').length, cols: document.querySelectorAll('.tv-col').length, blocks: document.querySelectorAll('.tv-block').length, allday: document.querySelectorAll('.tv-allday-cell').length, scroll: document.getElementById('tv-week-scroll').scrollTop }));
  assert(week.heads === 7 && week.cols === 7 && week.allday === 7 && week.blocks >= 1, `Week: 7 columns, all-day row, timed blocks (got ${JSON.stringify(week)})`);
  const nowH = new Date(Date.now() + 7 * 3600000).getUTCHours();
  assert(nowH < 2 || week.scroll > 0, 'Week opens near the current time');
  await page.screenshot({ path: `${OUTPUT}/tasks_week.png` });

  // --- Month: 42 cells; tapping a day opens Schedule there ---
  await page.evaluate(() => setTasksView('month'));
  await page.waitForSelector('#tasks-monthview:not([hidden]) .tv-mcell');
  assert((await page.$$('.tv-mcell')).length === 42, 'Month: a 6 x 7 grid');
  const target = await page.$eval('.tv-mcell:not(.is-outside):nth-child(20)', (b) => b.dataset.tvDay);
  await page.click(`.tv-mcell[data-tv-day="${target}"]`);
  await page.waitForSelector('#tasks-schedule:not([hidden]) .tv-day', { timeout: 10000 });
  assert((await page.$eval('#tasks-schedule .tv-day', (d) => d.dataset.ymd)) === target, `a day in Month opens Schedule at that date (${target})`);

  // --- Switch to the List and back; remembered ---
  await page.click('#tasks-mode-switch');
  assert(await page.isVisible('#tasks-listview') && await page.isVisible('#week-strip') && await page.isHidden('#tasks-cal'), 'the switch shows the List (week strip, timeline)');
  await page.reload();
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  await page.click('.nav-tab[data-tab="tasks"]');
  await page.waitForTimeout(1500);
  assert(await page.isVisible('#tasks-listview'), 'the List is remembered after a reload');
  await page.click('#tasks-mode-switch');
  assert(await page.isVisible('#tasks-schedule'), 'and the switch goes back to the last calendar view (Schedule)');

  // --- Tapping a reminder opens it ---
  await page.click('.nav-tab[data-tab="tasks"]');
  await page.click('#tasks-today');
  await page.waitForSelector('#tasks-schedule .tv-reminder', { timeout: 10000 });
  await page.click('#tasks-schedule .tv-reminder');
  assert(await page.isVisible('#task-modal') && (await page.inputValue('#task-title')).length > 0, 'a reminder opens its sheet');

  assert(errors.length === 0, `no page JS errors (got ${JSON.stringify(errors)})`);
  await browser.close();
  seed('--reset');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e.message.split('\n')[0]); try { seed('--reset'); } catch { /* ignore */ } process.exit(1); });
