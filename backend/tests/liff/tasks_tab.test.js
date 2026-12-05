// Tasks tab (liff-app/tasks.js + tasksviews.js, final design): Week opens on
// today with the Now line, to-dos and notes in the all-day row, the To-dos
// page (tick, sort by date), Day view from the strip, the + speed dial and
// quick add ("Muek found" reads the date and time), the add/edit sheet
// (presets, repeat, category, importance), the item detail page, the mini
// month and the Settings Google Calendar card (not connected).
const { BASE, OUTPUT, openTab } = require('../lib');
const { chromium } = require('playwright-core');
const { createClient } = require('@supabase/supabase-js');

require('fs').mkdirSync(OUTPUT, { recursive: true });
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const U = `test_tasks_${Date.now()}`;
const OFFSET = 7 * 3600000;
const bkkYmd = (d) => new Date(d.getTime() + OFFSET).toISOString().slice(0, 10);
const at = (ymd, hm) => new Date(`${ymd}T${hm}:00+07:00`).toISOString();
const today = bkkYmd(new Date());
const tomorrow = bkkYmd(new Date(Date.now() + 86400000));

(async () => {
  await db.from('users').insert({ line_user_id: U, display_name: 'Tasks Test' });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    // Seed: a reminder later today (or tomorrow when it's late), a past one
    // today, a daily repeat, a to-do and a note.
    const later = new Date(Date.now() + 2 * 3600000);
    const laterYmd = bkkYmd(later);
    const ins = async (row) => (await db.from('reminders').insert({ line_user_id: U, ...row }).select().single()).data;
    const call = await ins({ title: 'Call the bank', remind_at: later.toISOString(), next_fire_at: later.toISOString(), importance: 1, category: 'finance' });
    // An hour ago, but never before today's Bangkok midnight (the test may run just after it).
    const todayStart = new Date(`${today}T00:00:00+07:00`).getTime();
    const past = new Date(Math.max(Date.now() - 3600000, todayStart + 60000));
    await ins({ title: 'Morning pills', remind_at: past.toISOString(), last_fired_at: past.toISOString(), fire_count: 1, category: 'health' });
    const dailyAt = at(tomorrow, '08:00');
    await ins({ title: 'Stand-up', repeat: 'daily', remind_at: dailyAt, anchor_at: dailyAt, next_fire_at: dailyAt, category: 'work' });
    await ins({ title: 'Buy milk' });
    await db.from('notes').insert({ line_user_id: U, body: 'Office wifi: ask reception', note_date: today });

    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('https://static.line-scdn.net/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow(o) { window.__opened = o; }, isApiAvailable: () => false,
      getProfile: async () => ({ userId: '${U}', displayName: 'Tasks Test', pictureUrl: '' }) };` }));
    await page.goto(`${BASE}/liff/`);
    await page.waitForSelector('#app:not([hidden])', { timeout: 15000 });

    // --- Nav: six tabs, Tasks second, labels on one line ---
    const nav = await page.$$eval('.nav-tab', (ts) => ts.map((x) => ({ tab: x.dataset.tab, label: x.textContent.trim(), over: x.scrollWidth > x.clientWidth + 1 })));
    assert(nav.length === 5 && nav[1].tab === 'tasks' && nav[1].label === 'Tasks' && nav.every((n) => !n.over), `five items, Tasks second, no overflow (got ${JSON.stringify(nav)})`);

    await page.click('.nav-tab[data-tab="tasks"]');
    await page.waitForSelector('#tasks-weekview:not([hidden]) .tv-grid', { timeout: 15000 });
    const strip = await page.$$eval('#tasks-strip .tv-strip-day', (ds) => ds.map((d) => ({ ymd: d.dataset.tvStrip, today: !!d.querySelector('.is-today') })));
    assert(strip.length === 7 && strip.filter((d) => d.today).length === 1 && strip.find((d) => d.today).ymd === today, `Week opens on this week, today marked (got ${JSON.stringify(strip)})`);

    // --- Week: timed blocks, the Now line, to-dos and notes in the all-day row ---
    await page.waitForSelector('.tv-block[aria-label^="Morning pills"]', { timeout: 10000 });
    assert(await page.$('.tv-now'), 'the Now line on today');
    if (laterYmd === today) assert(await page.$('.tv-block[aria-label^="Call the bank"]'), 'the upcoming reminder is on the grid');
    const allday = await page.$$eval('#tasks-allday .tv-allday-item .tv-chip-t', (n) => n.map((x) => x.textContent));
    assert(allday.includes('Buy milk') && allday.includes('Office wifi: ask reception'), `to-do and note in the all-day row (got ${JSON.stringify(allday)})`);
    await page.screenshot({ path: `${OUTPUT}/tasks_today_light.png`, fullPage: true });

    // --- To-dos page: tick the to-do ---
    await page.click('#tasks-mode-switch');
    await page.waitForSelector('#tasks-todopage:not([hidden]) .tv-todo-row');
    const todoTitles = await page.$$eval('.tv-todo-title', (n) => n.map((x) => x.textContent));
    assert(['Buy milk', 'Call the bank', 'Stand-up'].every((x) => todoTitles.includes(x)), `the To-dos page lists everything (got ${JSON.stringify(todoTitles)})`);
    const tabs = await page.$$eval('.tv-todo-tab', (n) => n.map((x) => x.textContent));
    assert(tabs[0] === 'My to-dos' && tabs.includes('Finance') && tabs.includes('Work'), `list tabs: My to-dos then the categories in use (got ${tabs})`);
    await Promise.all([page.waitForResponse((r) => r.url().includes('/done') && r.request().method() === 'POST'), page.click('[aria-label="Complete Buy milk"]')]);
    await page.waitForFunction(() => document.querySelector('[data-tv-done]'), null, { timeout: 10000 }).catch(() => {});
    assert((await page.textContent('[data-tv-done]')).includes('Completed (1)') && (await db.from('reminders').select('status').eq('title', 'Buy milk').eq('line_user_id', U).single()).data.status === 'done', 'to-do ticked (saved, under Completed)');
    await page.click('[data-tv-sort]');
    const groups = await page.$$eval('.tv-group-label', (n) => n.map((x) => x.textContent));
    assert(groups.includes('Tomorrow'), `Sort by date groups the list (got ${groups})`);
    await page.click('[data-tv-sort]');

    // --- Tomorrow in Day view: the daily repeat ---
    await page.click('#tasks-cal-switch');
    await page.click(`#tasks-strip [data-tv-strip="${tomorrow}"]`).catch(async () => { await page.evaluate((y) => { tv.view = 'day'; selectDay(y); }, tomorrow); });
    await page.waitForSelector('#tasks-dayhead:not([hidden])', { timeout: 10000 });
    await page.waitForSelector('.tv-block[aria-label^="Stand-up"]', { timeout: 10000 }).catch(() => {});
    assert((await page.getAttribute('.tv-block[aria-label^="Stand-up"]', 'aria-label') || '').includes('08:00'), 'tomorrow shows the 08:00 daily stand-up');
    assert(!(await page.$('.tv-now')), 'no Now line on other days');

    // --- + speed dial, quick add reads the date and time ---
    assert((await page.getAttribute('#fab-add', 'aria-label')) === 'Add reminder or note', 'the Add button adds reminders on this tab');
    await page.click('#fab-add');
    const dial = await page.$$eval('#tasks-fab-menu .tv-fab-item', (n) => n.map((x) => x.textContent.trim()));
    assert(JSON.stringify(dial) === JSON.stringify(['Note', 'Bill to pay', 'To-do', 'Reminder']), `+ offers Note, Bill to pay, To-do, Reminder (got ${dial})`);
    await page.click('[data-tv-add="todo"]');
    await page.fill('#tv-qa-title', 'Call mom tomorrow 7pm');
    await page.waitForSelector('[data-tv-found="all"]');
    await page.click('[data-tv-found="all"]');
    await Promise.all([page.waitForResponse((r) => r.url().includes(`/reminders/${U}`) && r.request().method() === 'POST'), page.click('#tv-qa-save')]);
    const mom = (await db.from('reminders').select('*').eq('line_user_id', U).eq('title', 'Call mom tomorrow 7pm').single()).data;
    assert(mom && new Date(mom.remind_at).toISOString() === at(tomorrow, '19:00'), 'quick add: "tomorrow 7pm" saved as tomorrow 19:00 Bangkok');

    // --- The full add sheet with a preset ---
    await page.evaluate(() => openTaskModal(null));
    await page.waitForSelector('#task-modal:not([hidden])');
    await page.fill('#task-title', 'Pay rent');
    await page.click('#task-presets [data-preset="tomorrow"]');
    assert((await page.inputValue('#task-date')) === tomorrow && (await page.inputValue('#task-time')) === '09:00', 'Tomorrow 09:00 preset fills date and time');
    await page.click('#task-categories [data-category="finance"]');
    await page.click('#task-importance [data-importance="2"]');
    assert((await page.textContent('#task-importance-help')).includes('15, 45, 90 and 180 minutes'), 'importance help text');
    // Visible ones only: "This evening 18:00" hides itself after 17:30.
    const optH = await page.$$eval('.importance-option, .preset, .category-chip', (bs) => Math.min(...bs.filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect().height)));
    assert(optH >= 44, `controls are tappable: >= 44px (got ${optH})`);
    await Promise.all([page.waitForResponse((r) => r.url().includes(`/reminders/${U}`) && r.request().method() === 'POST'), page.click('#task-save')]);
    await page.waitForSelector('#task-modal', { state: 'hidden', timeout: 10000 });
    const rent = (await db.from('reminders').select('*').eq('line_user_id', U).eq('title', 'Pay rent').single()).data;
    assert(rent && rent.importance === 2 && rent.category === 'finance' && new Date(rent.remind_at).toISOString() === at(tomorrow, '09:00'), 'saved: must-not-miss, finance, tomorrow 09:00 Bangkok');
    await page.waitForSelector('.tv-block[aria-label^="Pay rent"]', { timeout: 10000 }).catch(() => {});
    assert(await page.$('.tv-block[aria-label^="Pay rent"]'), 'shows on tomorrow');

    // --- Validation + repeat ---
    await page.evaluate(() => openTaskModal(null));
    await page.click('#task-save');
    assert((await page.textContent('#task-modal-error')) === 'Add what to remind you about.', 'title required');
    await page.fill('#task-title', 'Water plants');
    await page.click('#task-repeat-switch'); // v5: Repeat is a switch
    assert(await page.isHidden('#task-presets') && await page.isVisible('#task-repeat') && (await page.inputValue('#task-time')) === '09:00', 'repeat mode: presets hidden, repeat select shown, 09:00 default');
    await page.selectOption('#task-repeat', 'weekly');
    await Promise.all([page.waitForResponse((r) => r.url().includes(`/reminders/${U}`) && r.request().method() === 'POST'), page.click('#task-save')]);
    await page.waitForSelector('#task-modal', { state: 'hidden', timeout: 10000 });
    assert((await db.from('reminders').select('repeat').eq('line_user_id', U).eq('title', 'Water plants').single()).data.repeat === 'weekly', 'weekly repeat saved');

    // --- Detail page, Edit ---
    await page.click('.tv-block[aria-label^="Pay rent"]');
    await page.waitForSelector('#tasks-detail:not([hidden])');
    const detail = await page.textContent('#tasks-detail');
    assert(detail.includes('Pay rent') && detail.includes('Finance') && detail.includes('Pings at 09:00 · 09:15 · 09:45 · 10:30 · 12:00') && detail.includes('Snooze 15 min'), `detail: list, pings, Snooze and Done (got "${detail.replace(/\s+/g, ' ').slice(0, 200)}")`);
    await page.click('#tasks-detail [aria-label="Edit"]');
    await page.waitForSelector('#task-modal:not([hidden])');
    assert((await page.inputValue('#task-title')) === 'Pay rent' && await page.isHidden('#task-kind') && await page.isVisible('#task-delete'), 'edit sheet prefilled, with Delete');
    await page.fill('#task-title', 'Pay rent (condo)');
    await Promise.all([page.waitForResponse((r) => r.request().method() === 'PUT'), page.click('#task-save')]);
    await page.waitForSelector('#task-modal', { state: 'hidden', timeout: 10000 });
    assert((await db.from('reminders').select('title').eq('id', rent.id).single()).data.title === 'Pay rent (condo)', 'edit saved');

    // --- Notes from the + ---
    await page.click('#fab-add');
    await page.click('[data-tv-add="note"]');
    await page.waitForSelector('#note-form:not([hidden])');
    assert((await page.inputValue('#note-date')) === tomorrow, 'a new note files under the selected day');
    await page.fill('#note-body', 'Bring the passport');
    await Promise.all([page.waitForResponse((r) => r.url().includes('/notes/') && r.request().method() === 'POST'), page.click('#note-save')]);
    await page.waitForSelector('#task-modal', { state: 'hidden', timeout: 10000 });
    await page.waitForFunction(() => [...document.querySelectorAll('#tasks-allday .tv-allday-item')].some((x) => x.textContent.startsWith('Bring the passport')), null, { timeout: 10000 }).catch(() => {});
    assert((await page.$$eval('#tasks-allday .tv-allday-item .tv-chip-t', (n) => n.map((x) => x.textContent))).includes('Bring the passport'), 'the note shows on its day');

    // --- Mini month from the title ---
    await page.click('#tasks-month-button');
    await page.waitForSelector('#tasks-mini:not([hidden]) [data-tv-mini]');
    const [ty, tm] = tomorrow.split('-').map(Number);
    assert((await page.$$('#tasks-mini [data-tv-mini]')).length === new Date(Date.UTC(ty, tm, 0)).getUTCDate(), 'mini month: one button per day');
    assert(await page.$(`#tasks-mini [data-tv-mini="${tomorrow}"] .tv-mini-dots i`), 'dots on days with items');
    await page.click('#tasks-today');
    await page.waitForFunction((d) => !document.querySelector('#tasks-mini:not([hidden])') && document.querySelector('#tasks-strip .is-today')?.parentElement.dataset.tvStrip === d, today, { timeout: 10000 }).catch(() => {});
    assert(await page.isHidden('#tasks-mini'), 'Today closes the mini month and jumps back');

    // --- Dark mode screenshot + overflow ---
    await page.evaluate(() => setTheme('dark'));
    await page.screenshot({ path: `${OUTPUT}/tasks_today_dark.png`, fullPage: true });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no horizontal scroll');

    // --- Settings: Google Calendar card ---
    await openTab(page, 'settings');
    await page.waitForFunction(() => document.getElementById('gcal-status-text').textContent.length > 20, null, { timeout: 10000 });
    const gtext = await page.textContent('#gcal-status-text');
    const configured = !(await page.isHidden('#gcal-connect'));
    assert(configured ? gtext.includes('Read-only') : gtext.includes('not set up'), `calendar card explains its state (got "${gtext}")`);
    assert(await page.isHidden('#gcal-disconnect'), 'no Disconnect when not connected');
    assert(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await page.context().close();
  } finally {
    await browser.close();
    await db.from('users').delete().eq('line_user_id', U);
  }
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e); console.log('FAIL: crashed'); await db.from('users').delete().eq('line_user_id', U); process.exit(1); });
