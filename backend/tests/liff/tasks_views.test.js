// Tasks views (liff-app/tasksviews.js, final design) on the QA seed: Week
// is the default (strip, all-day row, time grid near now, legend), the view
// menu is a popover with Schedule / Week / Month (+ "Each day shows" on
// Month), Schedule starts today with a month banner, Month has one cell per
// day and a tap opens Schedule there, the Calendar | To-dos switch is
// remembered, tapping a reminder opens its detail page, and the burger
// drawer has the three calendar filters, How items look and Settings.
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
  await page.waitForSelector('#tasks-weekview:not([hidden]) .tv-grid', { timeout: 15000 });

  // --- Week (default) ---
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const bkk = new Date(Date.now() + 7 * 3600000);
  const title = await page.textContent('#tasks-month-title');
  assert(months.some((m) => title.startsWith(m)), `header: the month as the title (got ${title})`);
  assert(await page.isHidden('#tasks-todopage') && (await page.getAttribute('#tasks-view-button', 'aria-label')) === 'View: Week', 'Week by default; the To-dos page is hidden');
  const week = await page.evaluate(() => ({ strip: document.querySelectorAll('#tasks-strip .tv-strip-day').length, lines: document.querySelectorAll('.tv-vline').length, blocks: document.querySelectorAll('.tv-block').length, allday: document.querySelectorAll('.tv-allday-item').length, legend: !document.getElementById('tasks-legend').hidden }));
  assert(week.strip === 7 && week.lines === 7 && week.blocks >= 1 && week.allday >= 1 && week.legend, `Week: 7 days, all-day row, timed blocks, legend (got ${JSON.stringify(week)})`);
  await page.waitForTimeout(300);
  const nowH = bkk.getUTCHours();
  assert(nowH < 5 || (await page.evaluate(() => document.scrollingElement.scrollTop)) > 0, 'Week opens near the current time');
  await page.screenshot({ path: `${OUTPUT}/tasks_week.png` });

  // --- View menu: Schedule / Week / Month ---
  await page.click('#tasks-view-button');
  const opts = await page.$$eval('#tasks-view-menu [role="menuitemradio"]', (n) => n.map((x) => ({ t: x.textContent.trim(), on: x.getAttribute('aria-checked') })));
  assert(JSON.stringify(opts.map((o) => o.t)) === JSON.stringify(['Schedule', 'Week', 'Month']) && opts[1].on === 'true', `views: Schedule, Week (checked), Month (got ${JSON.stringify(opts)})`);
  await page.click('#tasks-view-menu [data-tv-view="schedule"]');
  await page.waitForSelector('#tasks-schedule:not([hidden]) .tv-day');
  const first = await page.$eval('#tasks-schedule .tv-day', (d) => ({ today: d.classList.contains('is-today'), titles: [...d.querySelectorAll('.tv-title')].map((x) => x.textContent) }));
  assert(first.today && first.titles.includes('Renew the passport') && first.titles.includes('Buy a phone charger'), `Schedule: today first, with the open to-dos (got ${JSON.stringify(first)})`);
  assert((await page.$$('#tasks-schedule .tv-month-banner')).length >= 1, 'a month banner');
  await page.screenshot({ path: `${OUTPUT}/tasks_schedule.png` });

  // --- Month: a cell per day; tapping a day opens Schedule there ---
  await page.evaluate(() => setTasksView('month'));
  await page.waitForSelector('#tasks-monthview:not([hidden]) .tv-mcell[data-tv-mday]');
  const [by, bm] = [bkk.getUTCFullYear(), bkk.getUTCMonth() + 1];
  const cells = await page.$$eval('.tv-mcell[data-tv-mday]', (n) => n.map((x) => x.dataset.tvMday));
  assert(cells.length === new Date(Date.UTC(by, bm, 0)).getUTCDate(), 'Month: one cell per day');
  const target = cells[Math.min(19, cells.length - 1)];
  await page.click(`.tv-mcell[data-tv-mday="${target}"]`);
  await page.waitForSelector('#tasks-schedule:not([hidden]) .tv-day', { timeout: 10000 });
  assert((await page.$eval('#tasks-schedule .tv-day', (d) => d.dataset.ymd)) >= target && (await page.getAttribute('#tasks-view-button', 'aria-label')) === 'View: Schedule', `a day in Month opens Schedule from that date (${target})`);

  // --- Each day shows: dots / bars / titles ---
  await page.evaluate(() => setTasksView('month'));
  await page.click('#tasks-view-button');
  assert((await page.$$('#tasks-view-menu [data-tv-density]')).length === 3, 'on Month the view menu offers "Each day shows"');
  await page.click('#tasks-view-menu [data-tv-density="dots"]');
  assert(await page.$('.tv-mgrid.tv-density-dots .tv-mdots i') && !(await page.$('.tv-mchip')) && (await page.evaluate(() => localStorage.getItem('tasksDensity'))) === 'dots', 'Dots: a dot per item, no titles, saved');
  await page.screenshot({ path: `${OUTPUT}/tasks_month_dots.png` });

  // --- The switch: To-dos and back; remembered ---
  await page.click('#tasks-mode-switch');
  assert(await page.isVisible('#tasks-todopage') && await page.isHidden('#tasks-cal') && (await page.textContent('#tasks-month-title')) === 'To-dos', 'the switch shows the To-dos page');
  await page.reload();
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  await page.click('.nav-tab[data-tab="tasks"]');
  await page.waitForSelector('#tasks-todopage:not([hidden])', { timeout: 15000 }).catch(() => {});
  assert(await page.isVisible('#tasks-todopage'), 'To-dos is remembered after a reload');
  await page.click('#tasks-cal-switch');
  assert(await page.isVisible('#tasks-monthview'), 'and the switch goes back to the last calendar view (Month)');

  // --- Tapping a reminder opens its detail page ---
  await page.evaluate(() => setTasksView('schedule'));
  await page.click('#tasks-today');
  await page.waitForSelector('#tasks-schedule [data-tv-kind="reminder"]', { timeout: 10000 });
  await page.click('#tasks-schedule [data-tv-kind="reminder"]');
  assert(await page.isVisible('#tasks-detail') && (await page.textContent('#tasks-detail-title')).length > 0 && (await page.textContent('#tasks-detail')).includes('Pings at'), 'a reminder opens its detail page');
  await page.click('#tasks-detail [aria-label="Close"]');

  // --- Burger drawer: Show on calendar, How items look, Settings ---
  await page.click('#tasks-menu-button');
  assert(await page.isVisible('#tasks-drawer .drawer-panel') && (await page.$$('#tasks-drawer-filters [role="checkbox"]')).length === 3, 'the burger opens the drawer with three calendar filters');
  const yours = () => page.$$eval('#tasks-schedule [data-tv-kind="reminder"], #tasks-schedule [data-tv-kind="todo"]', (n) => n.length);
  const before = await yours();
  await page.click('#tasks-drawer-filters [data-tv-show="yours"]');
  assert(before > 0 && (await yours()) === 0, `turning Yours off hides reminders and to-dos (before ${before})`);
  assert(JSON.parse(await page.evaluate(() => localStorage.getItem('tasksShow2'))).yours === false, 'the choice is saved on the phone');
  await page.click('#tasks-drawer-filters [data-tv-show="yours"]');
  assert((await yours()) === before, 'and on again brings them back');
  await page.keyboard.press('Escape');
  assert(await page.isHidden('#tasks-drawer'), 'Escape closes the drawer');
  await page.click('#tasks-legend [aria-label="Hide the legend"]');
  assert(await page.isHidden('#tasks-legend'), 'the legend can be hidden');
  await page.click('#tasks-menu-button');
  await page.click('#tasks-drawer-look');
  assert(await page.isVisible('#tasks-legend') && await page.isHidden('#tasks-drawer'), 'How items look shows the legend again');
  await page.click('#tasks-menu-button');
  await page.click('#tasks-drawer-settings');
  assert(await page.isVisible('#tab-settings') && await page.isHidden('#tasks-drawer'), 'Settings in the drawer opens Settings');

  assert(errors.length === 0, `no page JS errors (got ${JSON.stringify(errors)})`);
  await browser.close();
  seed('--reset');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e.message.split('\n')[0]); try { seed('--reset'); } catch { /* ignore */ } process.exit(1); });
