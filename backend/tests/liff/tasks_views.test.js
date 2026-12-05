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
const addDaysStr = (ymd, n) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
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

  // --- Round 2 (S4): type icons, events, to-dos and bills in the all-day strip, 44px hit areas ---
  const api = (method, url, body) => page.evaluate(async ([m, u, b]) => { const r = await fetch(`/api${u}`, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { ok: r.ok, status: r.status, json: await r.json().catch(() => ({})) }; }, [method, url, body || null]);
  const dayAt = (ymd, hm) => new Date(`${ymd}T${hm}:00+07:00`).toISOString();
  const wk = await page.evaluate(() => tvDays());
  const colA = wk[0] >= (await page.evaluate(() => bangkokYmd())) ? wk[0] : wk[6];
  const evDay = wk[wk.length - 1];
  const made = {};
  made.event = await api('POST', `/reminders/${U}`, { title: 'Team lunch', kind: 'event', remind_at: dayAt(evDay, '12:00'), end_at: dayAt(evDay, '14:00') });
  made.allday = await api('POST', `/reminders/${U}`, { title: 'Trip away', kind: 'event', all_day: true, remind_at: dayAt(wk[1], '00:00'), end_at: dayAt(addDaysStr(wk[1], 2), '00:00') });
  made.todo = await api('POST', `/reminders/${U}`, { title: 'Dated chore', kind: 'todo', remind_at: dayAt(wk[2], '09:00') });
  const cats = await api('GET', `/categories/${U}`);
  const cat = (cats.json.categories || cats.json || [])[0];
  made.bill = cat ? await api('POST', `/recurring/${U}`, { category_id: cat.id, amount: 399, type: 'expense', description: 'Mobile bill', frequency: 'monthly', start_date: wk[3] }) : { ok: false };
  const v2 = made.event.ok && made.allday.ok;
  await page.evaluate(() => { tv.moneyFor = null; getCache.clear(); return reloadTasks(); });
  await page.waitForTimeout(1500);
  const icons = await page.evaluate(() => {
    const q = (sel) => [...document.querySelectorAll(sel)].map((x) => x.dataset.ico);
    return { blocks: q('.tv-block .tv-ico'), chips: q('#tasks-allday .tv-allday-item .tv-ico') };
  });
  assert(icons.blocks.includes('bell') && icons.blocks.every((k) => ['calendar', 'bell', 'google'].includes(k)), `every timed block carries a type icon (got ${JSON.stringify(icons.blocks)})`);
  assert(icons.chips.length > 0 && icons.chips.every(Boolean) && icons.chips.includes('todo'), `all-day items carry icons, to-dos as a tick (got ${JSON.stringify(icons.chips)})`);
  if (v2) assert(icons.blocks.includes('calendar') && icons.chips.includes('calendar'), 'events: the calendar icon on the block and on the all-day chip');
  else console.log('SKIP: events API not available yet (migration 039 / backend in progress)');
  if (made.bill.ok) {
    const bill = await page.evaluate(() => { const c = [...document.querySelectorAll('#tasks-allday .tv-allday-item')].find((x) => x.querySelector('[data-ico="bill"]') && x.textContent.includes('Mobile bill')); return c ? { sub: c.querySelector('.tv-chip-2')?.textContent, glyph: c.querySelector('.tv-glyph')?.textContent } : null; });
    assert(bill && bill.glyph === '฿' && /฿?399/.test(bill.sub), `a bill sits in the all-day strip with its amount (got ${JSON.stringify(bill)})`);
  }
  const todoChip = await page.evaluate(() => { const c = [...document.querySelectorAll('#tasks-allday .tv-allday-item')].find((x) => x.textContent.includes('Dated chore')); return c ? c.querySelector('.tv-chip-2')?.textContent : null; });
  assert(todoChip === 'To-do' || (await page.evaluate(() => !tasks.data.reminders.some((r) => r.title === 'Dated chore'))), `a dated to-do sits in the all-day strip labelled To-do (got ${todoChip})`);
  if (v2) {
    const span = await page.evaluate(() => { const c = [...document.querySelectorAll('#tasks-allday .tv-allday-item')].find((x) => x.textContent.includes('Trip away')); const col = document.querySelector('#tasks-allday').getBoundingClientRect().width / 7; return c ? Math.round(c.getBoundingClientRect().width / col) : 0; });
    assert(span === 2, `an all-day event spans its days in the strip (spans ${span} columns)`);
    const ev = await page.evaluate(() => { const b = [...document.querySelectorAll('.tv-block')].find((x) => x.textContent.includes('Team lunch')); return b ? Math.round(b.querySelector('.tv-block-v').getBoundingClientRect().height) : 0; });
    assert(ev >= 90 && ev <= 106, `a timed event is a block from start to end (2 h = ~102 px, got ${ev})`);
    await page.click('.tv-block[aria-label^="Team lunch"]');
    assert(await page.isVisible('#tasks-detail') && !(await page.textContent('#tasks-detail')).match(/Mark done|Done|Snooze|Overdue|late/i), 'an event detail has no Done, Snooze or overdue');
    await page.click('#tasks-detail [aria-label="Close"]');
  }
  // 44px hit areas around every block, chip and +n
  const small = await page.evaluate(() => [...document.querySelectorAll('.tv-block, .tv-allday-item, .tv-allday-more')].map((b) => { const r = b.getBoundingClientRect(); return { h: r.height, w: r.width, single: !b.dataset.lanes || b.dataset.lanes === '1' }; }).filter((r) => r.h < 43.5 || (r.single && r.w < 43.5)));
  assert(small.length === 0, `every block, chip and +n has a 44 px hit area (small: ${JSON.stringify(small)})`);
  const vis = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.tv-allday-v')].map((x) => x.getBoundingClientRect().height)));
  assert(vis <= 35, `the chips keep the board look, 34 px tall (got ${vis})`);
  // elementFromPoint at the edge of the 44 px area still hits the block
  const edge = await page.evaluate(() => { const b = [...document.querySelectorAll('.tv-block')].find((x) => x.getBoundingClientRect().height < 50 && x.getBoundingClientRect().top > 0) || document.querySelector('.tv-block'); if (!b) return true; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 2); return !!hit && !!hit.closest('.tv-block'); });
  assert(edge, 'a tap at the edge of the hit area reaches the block');
  assert((await page.$$eval('.tv-mchip, .tv-block, .tv-allday-item', (n) => n.filter((x) => /Must not miss/i.test(x.textContent)).length)) === 0 && !(await page.content()).includes('Must not miss'), 'no "Must not miss" anywhere (renamed Urgent)');
  // Today button: today's week is shown, so it hides
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  assert(await page.isHidden('#tasks-today'), 'Week: the Today button is hidden on today\'s week');
  await page.evaluate(() => { tasks.selected = addDays(bangkokYmd(), 21); selectDay(addDays(bangkokYmd(), 21)); });
  await page.waitForTimeout(1200);
  assert(await page.isVisible('#tasks-today'), 'Week: the Today button shows when another week is shown');
  await page.click('#tasks-today');
  await page.waitForTimeout(800);
  assert(await page.isHidden('#tasks-today'), 'and hides again after tapping it');
  await page.screenshot({ path: `${OUTPUT}/tasks_week_r2.png` });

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
  const monthPrefix = `${by}-${String(bm).padStart(2, '0')}-`;
  const cells = (await page.$$eval('.tv-mcell[data-tv-mday]', (n) => n.map((x) => x.dataset.tvMday))).filter((d) => d.startsWith(monthPrefix));
  assert(cells.length === new Date(Date.UTC(by, bm, 0)).getUTCDate(), 'Month: one cell per day');
  const target = cells[Math.min(19, cells.length - 1)];
  await page.click(`.tv-mcell[data-tv-mday="${target}"]`);
  await page.waitForSelector('#tasks-schedule:not([hidden]) .tv-day', { timeout: 10000 });
  assert((await page.$eval('#tasks-schedule .tv-day', (d) => d.dataset.ymd)) >= target && (await page.getAttribute('#tasks-view-button', 'aria-label')) === 'View: Schedule', `a day in Month opens Schedule from that date (${target})`);

  // --- Month: one continuous scroll into the next month, Today shows only off screen ---
  await page.evaluate(() => { selectDay(bangkokYmd()); setTasksView('month'); });
  await page.waitForSelector('#tasks-monthview .tv-mlabel');
  await page.waitForTimeout(800);
  const labels = await page.$$eval('#tasks-monthview .tv-mlabel', (n) => n.map((x) => x.textContent));
  const nxt = new Date(Date.UTC(by, bm, 1));
  const nxtName = `${months[nxt.getUTCMonth()]}${nxt.getUTCFullYear() !== by ? ` ${nxt.getUTCFullYear()}` : ''}`;
  assert(labels.length >= 2 && labels[1] === nxtName, `Month runs on into the next month with an inline label (got ${JSON.stringify(labels)}, want ${nxtName})`);
  const nextCells = await page.$$eval('#tasks-monthview .tv-mcell[data-tv-mday]', (n) => n.map((x) => x.dataset.tvMday));
  assert(nextCells.includes(`${nxt.getUTCFullYear()}-${String(nxt.getUTCMonth() + 1).padStart(2, '0')}-15`), 'the next month\'s days are in the same scroll');
  assert(await page.isHidden('#tasks-today'), 'Month: the Today button is hidden while today is on screen');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(1500);
  assert(await page.isVisible('#tasks-today'), 'Month: the Today button shows after scrolling away from today');
  const more = await page.$$eval('#tasks-monthview .tv-mlabel', (n) => n.length);
  assert(more >= 3, `scrolling near the end loads the following month (${more} month labels)`);
  const title2 = await page.textContent('#tasks-month-title');
  assert(months.some((x) => title2.startsWith(x)), `the header title follows the month on screen (${title2})`);
  assert(!(await page.$$eval('#tasks-monthview .tv-mchip-t', (n) => n.some((x) => x.textContent.includes('฿')))), 'month cells show amounts without the baht sign');
  await page.click('#tasks-today');
  await page.waitForTimeout(800);
  assert(await page.isHidden('#tasks-today'), 'Month: Today scrolls back and the button hides');
  await page.evaluate(() => setTasksView('month'));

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
  assert(await page.isHidden('#tasks-today'), 'Schedule starting today: the Today button is hidden');
  await page.waitForSelector('#tasks-schedule [data-tv-kind="reminder"]', { timeout: 10000 });
  await page.click('#tasks-schedule [data-tv-kind="reminder"]');
  assert(await page.isVisible('#tasks-detail') && (await page.textContent('#tasks-detail-title')).length > 0 && (await page.textContent('#tasks-detail')).includes('Pings at'), 'a reminder opens its detail page');
  await page.click('#tasks-detail [aria-label="Close"]');

  // --- Burger drawer: Show on calendar, How items look, Settings ---
  await page.click('#tasks-menu-button');
  assert(await page.isVisible('#tasks-drawer .drawer-panel') && (await page.$$('#tasks-drawer-filters [role="checkbox"]')).length === 3, 'the burger opens the drawer with three calendar filters');
  const yours = () => page.$$eval('#tasks-schedule [data-tv-kind="reminder"], #tasks-schedule [data-tv-kind="todo"]', (n) => n.length);
  await page.waitForTimeout(2000); // a Month scroll may still be loading its next month
  await page.evaluate(() => renderTasksView()); // the Month scroll loaded more days: redraw Schedule over all of them
  const before = await yours();
  await page.click('#tasks-drawer-filters [data-tv-show="yours"]');
  assert(before > 0 && (await yours()) === 0, `turning Yours off hides reminders and to-dos (before ${before})`);
  assert(JSON.parse(await page.evaluate(() => localStorage.getItem('tasksShow2'))).yours === false, 'the choice is saved on the phone');
  await page.click('#tasks-drawer-filters [data-tv-show="yours"]');
  const after = await yours();
  assert(after === before, `and on again brings them back (before ${before}, after ${after})`);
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
