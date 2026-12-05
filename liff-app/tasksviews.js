// Tasks, final design (docs/design/final MuekApp board "TasksC"): a calendar
// with Week (default; time grid), Day (tap a date in the strip), Schedule
// (agenda) and Month, plus the To-dos page (the switch next to the capsule).
// The header band holds the burger, the month title (tap: a mini month with
// month chips), the capsule (view menu, search) and the Calendar | To-dos
// switch; in Week and Day the band also carries the date strip and the
// all-day row. Items look like what they are: a reminder is filled with a
// bell, a to-do is outlined with a tick, Google Calendar is an outline, money
// dates (bills, salary, the budget cycle) are tinted, done is crossed out.
// Round 2 (S4): every item has a type icon (calendar event, bell reminder, tick
// to-do, baht bill, G Google); events run from start to end, to-dos and bills sit
// in the all-day strip, Month scrolls on into the next month, Today shows only
// when today is off screen. Tapping an item opens its detail page; + opens a speed dial (Note, Bill to
// pay, To-do, Reminder). Uses tasks.js's loaded window (tasks.data) and its
// helpers; money dates come from the recurring rules (GET /recurring/:u) and
// the billing cycle start day. Saved per phone: tasksView, tasksMode,
// tasksShow2, tasksDensity, tasksLegendHidden, tasksSortDate, tasksTipHidden.

const TV_PX = 52; // pixels per hour on the time grid
const TV_TOP = 8; // room above 00:00 for its label
const TV_I = {
  vschedule: '<rect x="3" y="4" width="18" height="6" rx="1"/><rect x="3" y="14" width="18" height="6" rx="1"/>',
  vday: '<rect x="5" y="4" width="14" height="16" rx="1"/><path d="M3 4h2"/><path d="M19 4h2"/><path d="M3 20h2"/><path d="M19 20h2"/>',
  vweek: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M7.5 4v16"/><path d="M12 4v16"/><path d="M16.5 4v16"/>',
  vmonth: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9.3h18"/><path d="M3 14.6h18"/><path d="M9 4v16"/><path d="M15 4v16"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  todo: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  circle: '<circle cx="12" cy="12" r="9"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  note: '<path d="M15.5 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z"/><path d="M15 3v6h6"/>',
  bill: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  up: '<path d="m7 14 5-5 5 5"/>',
  down: '<path d="m7 10 5 5 5-5"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  coins: '<circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/>',
  tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5"/>',
  gcal: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
  more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
  sort: '<path d="m3 8 4-4 4 4"/><path d="M7 4v16"/><path d="m21 16-4 4-4-4"/><path d="M17 20V4"/>',
  details: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h10"/>',
  calendar: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
  sparkles: '<path d="M9.94 14.06 4 20"/><path d="m14 4-1 3-3 1 3 1 1 3 1-3 3-1-3-1z"/><path d="M5 3v4"/><path d="M3 5h4"/>',
};
const tvSvg = (k, s = 20, sw = 2) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TV_I[k]}</svg>`;
const TV_VIEW_NAMES = { schedule: 'Schedule', day: 'Day', week: 'Week', month: 'Month' };
const TV_DENSITY = [['dots', 'Dots', 'Most compact'], ['bars', 'Bars', 'One bar per item'], ['titles', 'Titles', 'Names, up to 3 a day']];
const TV_WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const tvLs = (k, fallback) => { try { const v = localStorage.getItem(k); return v === null ? fallback : v; } catch { return fallback; } };
const tvSave = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

const tv = {
  view: (() => { const v = tvLs('tasksView', 'week'); return TV_VIEW_NAMES[v] ? v : 'week'; })(),
  mode: tvLs('tasksMode', tvLs('tasksView', '') === 'list' ? 'todos' : 'cal') === 'todos' ? 'todos' : 'cal',
  show: (() => { try { return { yours: true, money: true, cal: true, ...JSON.parse(tvLs('tasksShow2', '{}')) }; } catch { return { yours: true, money: true, cal: true }; } })(),
  density: (() => { const d = tvLs('tasksDensity', 'titles'); return ['dots', 'bars', 'titles'].includes(d) ? d : 'titles'; })(),
  legend: tvLs('tasksLegendHidden', '') !== '1',
  sortDate: tvLs('tasksSortDate', '') === '1',
  tip: tvLs('tasksTipHidden', '') !== '1',
  todoTab: 'all',
  doneOpen: false,
  miniOpen: false,
  money: [],
  moneyFor: null,
  items: new Map(), // key -> item, rebuilt on each render (taps open by key)
  scrolled: '',
  el: {
    band: document.getElementById('tasks-band'),
    title: document.getElementById('tasks-month-title'),
    chev: document.getElementById('tasks-month-chev'),
    monthBtn: document.getElementById('tasks-month-button'),
    viewBtn: document.getElementById('tasks-view-button'),
    calSw: document.getElementById('tasks-cal-switch'),
    todoSw: document.getElementById('tasks-mode-switch'),
    mini: document.getElementById('tasks-mini'),
    strip: document.getElementById('tasks-strip'),
    dayhead: document.getElementById('tasks-dayhead'),
    allday: document.getElementById('tasks-allday'),
    tabs: document.getElementById('tasks-todo-tabs'),
    legend: document.getElementById('tasks-legend'),
    cal: document.getElementById('tasks-cal'),
    schedule: document.getElementById('tasks-schedule'),
    week: document.getElementById('tasks-weekview'),
    month: document.getElementById('tasks-monthview'),
    todos: document.getElementById('tasks-todopage'),
    today: document.getElementById('tasks-today'),
    menu: document.getElementById('tasks-view-menu'),
    fab: document.getElementById('tasks-fab-menu'),
    detail: document.getElementById('tasks-detail'),
    drawer: document.getElementById('tasks-drawer'),
  },
};

// ---- Dates ----
const tvSel = () => tasks.selected || bangkokYmd();
const tvShortDate = (ymd) => { const [, m, d] = ymdParts(ymd); return `${WEEKDAY_SHORT[weekdayOf(ymd)]} ${d} ${MONTHS_LONG[m - 1].slice(0, 3)}`; };
const tvRel = (ymd) => { const t0 = bangkokYmd(); return ymd === t0 ? 'Today' : ymd === addDays(t0, 1) ? 'Tomorrow' : ymd === addDays(t0, -1) ? 'Yesterday' : tvShortDate(ymd); };
const tvMin = (iso) => { const [h, m] = bkkTime(iso).split(':').map(Number); return h * 60 + m; };
const tvHm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const tvDays = () => { const sel = tvSel(); if (tv.view === 'day') return [sel]; const s = mondayOf(sel); return Array.from({ length: 7 }, (_, i) => addDays(s, i)); };
const tvMonthLen = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12

// ---- Items ----
const tvGroup = (k) => (k === 'reminder' || k === 'todo' || k === 'note' || k === 'event' ? 'yours' : k === 'gcal' ? 'cal' : 'money');
const TV_KIND_NAME = { event: 'Event', reminder: 'Reminder', todo: 'To-do', bill: 'Bill', income: 'Income', gcal: 'Google Calendar event', note: 'Note', budget: 'Budget' };
const tvRangeShort = (s, e, full) => (!full && e - s >= 60 && s % 60 === 0 && e % 60 === 0 ? `${s / 60}–${e / 60}` : full ? `${tvHm(s)}–${tvHm(e)}` : tvHm(s));

// Money dates in the loaded window: each active rule's due days (daily rules
// would fill every day, so they stay in Budgets) and the budget cycle start.
function tvMoneyDays() {
  const out = new Map();
  if (!tasks.data) return out;
  const { start, end } = tasks.data;
  const add = (ymd, it) => { if (ymd >= start && ymd < end) { if (!out.has(ymd)) out.set(ymd, []); out.get(ymd).push({ ...it, ymd }); } };
  const [sy, sm] = ymdParts(start);
  const [ey, em] = ymdParts(end);
  const span = (ey - sy) * 12 + (em - sm) + 2; // from the month before the window to the month after it
  const months = Array.from({ length: span + 1 }, (_, i) => { const d = new Date(Date.UTC(sy, sm - 1 + i - 1, 1)); return [d.getUTCFullYear(), d.getUTCMonth() + 1]; });
  for (const r of tv.money) {
    if (!r.is_active || !r.next_run_date || r.frequency === 'daily') continue;
    const anchor = bkkYmdOf(r.next_run_date);
    const name = r.description || r.categories?.name || (r.type === 'income' ? 'Income' : 'Bill');
    const amount = Number(r.amount) || 0;
    const base = { kind: r.type === 'income' ? 'income' : 'bill', id: r.id, title: name, amount: r.type === 'income' ? formatBaht(amount, { sign: true }) : formatBaht(amount), all: true, rule: r };
    const [ay, am, ad] = ymdParts(anchor);
    if (r.frequency === 'monthly') {
      for (const [y, m] of months) { const ymd = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(ad, tvMonthLen(y, m))).padStart(2, '0')}`; add(ymd, { ...base, key: `m:${r.id}:${ymd}` }); }
    } else if (r.frequency === 'weekly') {
      const offset = Math.round((ymdToDate(start) - ymdToDate(anchor)) / DAY_MS);
      let ymd = addDays(anchor, Math.floor(offset / 7) * 7);
      for (; ymd < end; ymd = addDays(ymd, 7)) add(ymd, { ...base, key: `m:${r.id}:${ymd}` });
    } else if (r.frequency === 'yearly') {
      for (const y of new Set(months.map(([yy]) => yy))) { const ymd = `${y}-${String(am).padStart(2, '0')}-${String(Math.min(ad, tvMonthLen(y, am))).padStart(2, '0')}`; add(ymd, { ...base, key: `m:${r.id}:${ymd}` }); }
    }
    void ay;
  }
  const cycle = typeof currentUser !== 'undefined' && currentUser ? Number(currentUser.billing_cycle_start_day) || 1 : 0;
  if (cycle) {
    for (const [y, m] of months) {
      const ymd = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(cycle, tvMonthLen(y, m))).padStart(2, '0')}`;
      add(ymd, { kind: 'budget', id: 'cycle', key: `c:${ymd}`, title: 'Budget cycle starts', amount: '', all: true, cycle });
    }
  }
  return out;
}

// All-day events that run past their first day: the days they continue on.
function tvBuildMulti() {
  const map = new Map(tasks.data.reminders.map((r) => [r.id, r]));
  const out = [];
  for (const o of tasks.data.occurrences) {
    const r = map.get(o.reminder_id);
    if (!r || reminderKind(r) !== 'event' || !r.all_day) continue;
    const first = bkkYmdOf(o.at);
    const last = tvEventLast(r, o.at);
    if (last > first) out.push({ r, at: o.at, first, last });
  }
  return out;
}
const tvEventMs = (r) => (r.end_at && r.remind_at ? Math.max(0, new Date(r.end_at) - new Date(r.remind_at)) : 3600000);
// The last Bangkok day an all-day event covers (its end is exclusive).
const tvEventLast = (r, at) => bkkYmdOf(new Date(new Date(at).getTime() + Math.max(tvEventMs(r), DAY_MS) - 1).toISOString());
const tvAllDayEvent = (r, at, ymd, first, last) => ({ key: `ev:${r.id}:${at}:${ymd}`, spanKey: `ev:${r.id}:${at}`, kind: 'event', id: r.id, title: r.title, ymd, all: true, first, last, r });

// Everything on one Bangkok day, filtered by the drawer: reminder occurrences,
// events, dated to-dos, open undated to-dos (today), notes, Google Calendar
// events and money dates. Bills come from the recurring rules; the bill rows
// kept in reminders (recurring_id) are not drawn.
function tvDayItems(ymd, money) {
  const today = bangkokYmd();
  const out = [];
  for (const it of dayItems(ymd)) {
    if (it.kind === 'reminder') {
      const r = it.r;
      const rk = reminderKind(r);
      if (rk === 'bill') continue;
      if (rk === 'event') {
        if (r.all_day) out.push(tvAllDayEvent(r, it.at, ymd, ymd, tvEventLast(r, it.at)));
        else {
          const s = tvMin(it.at);
          out.push({ key: `ev:${r.id}:${it.at}`, kind: 'event', id: r.id, title: r.title, ymd, at: it.at, s, e: Math.min(s + Math.max(15, tvEventMs(r) / 60000), 1440), r });
        }
      } else if (rk === 'todo') {
        out.push({ key: `t:${r.id}:${ymd}`, kind: 'todo', id: r.id, title: r.title, ymd, all: true, done: r.status === 'done', r });
      } else {
        const s = tvMin(it.at);
        out.push({ key: `r:${r.id}:${it.at}`, kind: 'reminder', id: r.id, title: r.title, ymd, at: it.at, s, e: Math.min(s + 30, 1440), done: reminderState(r, it.at).done, r });
      }
    } else {
      const e = it.e;
      const title = e.title || e.summary || 'Event';
      if (!it.at) out.push({ key: `e:${e.id}:${ymd}`, spanKey: `e:${e.id}`, kind: 'gcal', id: e.id, title, ymd, all: true, ev: e });
      else {
        const s = tvMin(it.at);
        const len = e.end ? Math.max(15, (new Date(e.end) - new Date(it.at)) / 60000) : 60;
        out.push({ key: `e:${e.id}:${ymd}`, kind: 'gcal', id: e.id, title, ymd, at: it.at, s, e: Math.min(s + len, 1440), ev: e });
      }
    }
  }
  for (const m of (tv.multi || [])) if (m.first < ymd && ymd <= m.last) out.push(tvAllDayEvent(m.r, m.at, ymd, m.first, m.last));
  if (ymd === today) for (const r of tasks.data.reminders.filter((x) => !x.remind_at && x.status === 'open' && reminderKind(x) === 'todo')) out.push({ key: `t:${r.id}`, kind: 'todo', id: r.id, title: r.title, ymd, all: true, r });
  for (const n of tasks.data.notes.filter((x) => x.note_date === ymd)) out.push({ key: `n:${n.id}`, kind: 'note', id: n.id, title: n.body.split('\n')[0].slice(0, 80), ymd, all: true, n });
  for (const m of (money.get(ymd) || [])) out.push(m);
  return out.filter((it) => tv.show[tvGroup(it.kind)] !== false);
}

const tvLook = (it) => `tv-k-${it.done ? 'done' : it.kind}`;
// The type icon on every block and chip: calendar = event, bell = reminder,
// tick = to-do, baht = bill, G = Google Calendar.
const TV_GLYPH = { bill: '฿', income: '฿', gcal: 'G' };
function tvIcon(it, size = 12) {
  const k = it.kind;
  const svg = { event: 'calendar', reminder: 'bell', todo: 'todo', note: 'note', budget: 'wallet' }[k];
  const name = { gcal: 'google', income: 'bill', event: 'calendar', reminder: 'bell' }[k] || k;
  return `<span class="tv-ico tv-ico-${name}" data-ico="${name}" aria-hidden="true">${svg ? tvSvg(svg, size, 2.5) : `<span class="tv-glyph${k === 'gcal' ? ' is-g' : ''}">${TV_GLYPH[k]}</span>`}</span>`;
}
const tvWhen = (it) => {
  if (it.all) return it.last && it.last !== it.first ? `${tvShortDate(it.first)} – ${tvShortDate(it.last)} · all day` : `${tvShortDate(it.ymd)} · all day`;
  return `${tvShortDate(it.ymd)} · ${tvHm(it.s)}–${tvHm(it.e)}`;
};
const tvKeep = (it) => { tv.items.set(it.key, it); return escapeHtml(it.key); };
// The second line of an all-day chip: the amount for a bill, "To-do" for a to-do.
const tvChipSub = (it) => (it.amount ? it.amount : it.kind === 'todo' ? 'To-do' : '');
const tvAria = (it) => `${it.title}, ${(TV_KIND_NAME[it.kind] || '').toLowerCase()}${it.amount ? `, ${it.amount}` : ''}, ${tvWhen(it)}`;

// ---- Header band ----
function tvRenderBand() {
  const todos = tv.mode === 'todos';
  tv.el.band.classList.toggle('is-todos', todos);
  tv.el.calSw.setAttribute('aria-selected', String(!todos));
  tv.el.todoSw.setAttribute('aria-selected', String(todos));
  const sel = tvSel();
  const ref = tv.view === 'month' && tv.monthTop ? `${tv.monthTop}-01` : tv.view === 'week' && !tv.miniOpen ? addDays(mondayOf(sel), 6) : sel;
  const [y, m] = ymdParts(ref);
  tv.el.title.textContent = todos ? 'To-dos' : `${MONTHS_LONG[m - 1]}${y !== ymdParts(bangkokYmd())[0] ? ` ${y}` : ''}`;
  tv.el.title.parentElement.classList.toggle('is-long', !todos && tv.el.title.textContent.length >= 8);
  tv.el.monthBtn.disabled = todos;
  tv.el.monthBtn.setAttribute('aria-label', todos ? 'To-dos' : `${MONTHS_LONG[m - 1]} ${y}, choose a date`);
  tv.el.monthBtn.setAttribute('aria-expanded', String(tv.miniOpen));
  tv.el.chev.innerHTML = tvSvg(tv.miniOpen ? 'up' : 'down', 20);
  const icon = { schedule: 'vschedule', day: 'vday', week: 'vweek', month: 'vmonth' }[tv.view];
  tv.el.viewBtn.innerHTML = tvSvg(icon, 20);
  tv.el.viewBtn.setAttribute('aria-label', `View: ${TV_VIEW_NAMES[tv.view]}`);
}

function tvRenderMini(money) {
  tv.el.mini.hidden = !tv.miniOpen || tv.mode === 'todos';
  if (tv.el.mini.hidden) return;
  const sel = tvSel();
  const [y, m] = ymdParts(sel);
  const first = `${sel.slice(0, 8)}01`;
  const lead = (weekdayOf(first) + 6) % 7;
  const len = tvMonthLen(y, m);
  const today = bangkokYmd();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span class="tv-mini-cell" aria-hidden="true"></span>');
  for (let d = 1; d <= len; d++) {
    const ymd = `${sel.slice(0, 8)}${String(d).padStart(2, '0')}`;
    const its = tvDayItems(ymd, money);
    const cls = ymd === today ? ' is-today' : ymd === sel ? ' is-sel' : '';
    cells.push(`<button type="button" class="tv-mini-cell" data-tv-mini="${ymd}" aria-label="${tvShortDate(ymd)}${its.length ? `, ${its.length} item${its.length === 1 ? '' : 's'}` : ''}"><span class="tv-mini-n${cls}">${d}</span><span class="tv-mini-dots">${its.slice(0, 3).map((it) => `<i class="tv-dot-${it.done ? 'done' : it.kind}"></i>`).join('')}</span></button>`);
  }
  const chips = [];
  let lastYear = y;
  for (let k = -1; k <= 4; k++) {
    const d = new Date(Date.UTC(y, m - 1 + k, 1));
    const cy = d.getUTCFullYear();
    const cm = d.getUTCMonth() + 1;
    if (cy !== lastYear) { chips.push(`<span class="tv-chip-year">${cy}</span>`); lastYear = cy; }
    const on = k === 0;
    chips.push(`<button type="button" role="tab" class="tv-mchip-btn" aria-selected="${on}" data-tv-chip="${cy}-${String(cm).padStart(2, '0')}-01">${MONTHS_LONG[cm - 1].slice(0, 3)}</button>`);
  }
  tv.el.mini.innerHTML = `<div class="tv-mini-heads" aria-hidden="true">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span>${x}</span>`).join('')}</div>
    <div class="tv-mini-grid">${cells.join('')}</div>
    <div class="tv-mini-chips" role="tablist" aria-label="Month">${chips.join('')}</div>`;
}

function tvRenderStrip(days, money) {
  const timeline = tv.mode === 'cal' && (tv.view === 'week' || tv.view === 'day');
  tv.el.strip.hidden = !timeline;
  tv.el.allday.hidden = !timeline;
  tv.el.dayhead.hidden = !(timeline && tv.view === 'day');
  if (!timeline) return;
  const today = bangkokYmd();
  const sel = tvSel();
  const strip = tv.view === 'week' ? days : (() => { const s = mondayOf(sel); return Array.from({ length: 7 }, (_, i) => addDays(s, i)); })();
  tv.el.strip.classList.toggle('is-week', tv.view === 'week');
  tv.el.strip.innerHTML = strip.map((d) => {
    const cls = d === today ? ' is-today' : (tv.view === 'day' && d === sel) ? ' is-sel' : '';
    return `<button type="button" class="tv-strip-day" data-tv-strip="${d}" aria-label="${tvShortDate(d)}${tv.view === 'day' && d === sel ? ', showing' : ''}"><span class="tv-strip-wd">${['S', 'M', 'T', 'W', 'T', 'F', 'S'][weekdayOf(d)]}</span><span class="tv-strip-n${cls}">${Number(d.slice(8))}</span></button>`;
  }).join('');
  if (tv.view === 'day') {
    const [y, m, dd] = ymdParts(sel);
    tv.el.dayhead.innerHTML = `<span class="${sel === today ? 'is-today' : ''}">${TV_WDL[weekdayOf(sel)]} – ${dd} ${MONTHS_LONG[m - 1].slice(0, 3)} ${y + 543} BE</span>`;
  }
  // All-day row: items that span days are merged; at most 3 lanes, then "+n".
  const spans = [];
  days.forEach((d, i) => {
    for (const it of tvDayItems(d, money).filter((x) => x.all)) {
      const spanKey = it.spanKey || it.key;
      const prev = spans.find((s) => s.spanKey === spanKey && s.b === i - 1);
      if (prev) prev.b = i; else spans.push({ spanKey, it, a: i, b: i });
    }
  });
  const lanes = [];
  for (const s of spans) {
    let li = lanes.findIndex((ln) => ln.every(([x, y2]) => s.b < x || s.a > y2));
    if (li < 0) { lanes.push([]); li = lanes.length - 1; }
    lanes[li].push([s.a, s.b]);
    s.lane = li;
  }
  const n = days.length;
  const capped = lanes.length > 3;
  const hiddenPerDay = new Array(n).fill(0);
  const shown = spans.filter((s) => {
    if (!capped || s.lane < 2) return true;
    for (let i = s.a; i <= s.b; i++) hiddenPerDay[i] += 1;
    return false;
  });
  // Each chip is a 44px-tall button (the hit area) around a 34px chip.
  const html = shown.map((s) => `<button type="button" class="tv-allday-item" data-tv-open="${tvKeep(s.it)}" aria-label="${escapeHtml(tvAria(s.it))}" style="left:${(s.a * 100) / n}%;width:${((s.b - s.a + 1) * 100) / n}%;top:${s.lane * 44}px"><span class="tv-allday-v ${tvLook(s.it)}"><span class="tv-chip-1">${tvIcon(s.it, 11)}<span class="tv-chip-t">${escapeHtml(s.it.title)}</span></span>${tvChipSub(s.it) ? `<span class="tv-chip-2">${escapeHtml(tvChipSub(s.it))}</span>` : ''}</span></button>`);
  hiddenPerDay.forEach((k, i) => { if (k) html.push(`<button type="button" class="tv-allday-more" data-tv-sday="${days[i]}" aria-label="${k} more on ${tvShortDate(days[i])}" style="left:${(i * 100) / n}%;width:${100 / n}%;top:88px"><span class="tv-allday-v">+${k}</span></button>`); });
  tv.el.allday.style.height = `${spans.length ? Math.min(lanes.length, 3) * 44 : 8}px`;
  tv.el.allday.innerHTML = html.join('');
}

function tvRenderLegend() {
  tv.el.legend.hidden = tv.mode !== 'cal' || !tv.legend;
  if (tv.el.legend.hidden) return;
  const L = [['Stand-up', 'event', 'event'], ['Gym', 'reminder', 'reminder'], ['Charger', 'to-do', 'todo'], ['Rent', 'bill', 'bill'], ['Dentist', 'Google', 'gcal'], ['Paid', 'done', 'done']];
  tv.el.legend.innerHTML = `<span class="tv-legend-list">${L.map(([sample, label, k]) => `<span class="tv-legend-item"><span class="tv-legend-chip tv-k-${k}">${k === 'done' ? '' : tvIcon({ kind: k }, 11)}${sample}</span>${label}</span>`).join('')}</span>
    <button type="button" class="tv-legend-close" id="tv-legend-close" aria-label="Hide the legend">${tvSvg('x', 20)}</button>`;
}

// ---- Week and Day: the time grid ----
function tvRenderGrid(days, money) {
  const n = days.length;
  const today = bangkokYmd();
  const hours = Array.from({ length: 25 }, (_, h) => `<div class="tv-hline" style="top:${TV_TOP + h * TV_PX}px"></div><span class="tv-hlabel" style="top:${TV_TOP + h * TV_PX - 7}px">${tvHm(h * 60)}</span>`).join('');
  const vlines = days.map((_, i) => `<div class="tv-vline" style="left:${(i * 100) / n}%"></div>`).join('');
  const blocks = [];
  days.forEach((d, ci) => {
    const timed = tvDayItems(d, money).filter((x) => !x.all).sort((a, b) => a.s - b.s || (b.e - b.s) - (a.e - a.s));
    // Overlapping items share the column side by side.
    let cluster = [];
    let end = -1;
    const flush = () => {
      const lanes = [];
      for (const it of cluster) {
        let li = lanes.findIndex((e) => e <= it.s);
        if (li < 0) { lanes.push(it.e); li = lanes.length - 1; } else lanes[li] = it.e;
        it.lane = li;
      }
      for (const it of cluster) it.lanes = lanes.length;
      cluster = [];
    };
    for (const it of timed) { if (it.s >= end && cluster.length) flush(); cluster.push(it); end = Math.max(end, it.e); }
    if (cluster.length) flush();
    for (const it of timed) {
      const w = 100 / n / it.lanes;
      // The chip looks as the board draws it (a reminder is a 20px pill, an event at least 22px);
      // the button around it is at least 44px tall so it is easy to tap.
      const hv = it.kind === 'reminder' && !it.done ? 20 : Math.max(22, ((it.e - it.s) / 60) * TV_PX - 2);
      const pad = Math.max(0, (44 - hv) / 2);
      const top = TV_TOP + (it.s / 60) * TV_PX - pad;
      const showSub = (it.kind === 'event' || it.kind === 'gcal') || n <= 3;
      const sub = showSub ? `<span class="tv-block-sub">${tvRangeShort(it.s, it.e, n <= 3)}</span>` : '';
      blocks.push(`<button type="button" class="tv-block" data-lanes="${it.lanes}" data-tv-open="${tvKeep(it)}" aria-label="${escapeHtml(tvAria(it))}" style="left:calc(${(ci * 100) / n + it.lane * w}% + 1px);width:calc(${w}% - 2px);top:${top}px;height:${hv + 2 * pad}px"><span class="tv-block-v ${tvLook(it)}" style="top:${pad}px;bottom:${pad}px"><span class="tv-block-title">${tvIcon(it)}<span class="tv-block-t">${escapeHtml(it.title)}</span></span>${sub}</span></button>`);
    }
  });
  let now = '';
  const ti = days.indexOf(today);
  if (ti >= 0) {
    const nm = tvMin(new Date().toISOString());
    now = `<div class="tv-now" aria-hidden="true" style="left:${(ti * 100) / n}%;width:${100 / n}%;top:${TV_TOP + (nm / 60) * TV_PX - 1}px"></div>`;
  }
  tv.el.week.innerHTML = `<div class="tv-grid" style="height:${TV_TOP + 24 * TV_PX + 8}px">${hours}<div class="tv-cols">${vlines}${blocks.join('')}${now}</div></div>`;
  // Open near the current time once per view and week.
  const key = `${tv.view}:${days[0]}`;
  if (tv.scrolled !== key && !tv.el.week.hidden && !document.getElementById('tab-tasks').hidden) {
    tv.scrolled = key;
    requestAnimationFrame(() => {
      const nm = days.includes(today) ? tvMin(new Date().toISOString()) : 8 * 60;
      const gridTop = tv.el.week.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, Math.max(0, gridTop + (nm / 60) * TV_PX - 360));
    });
  }
}

// ---- Schedule ----
function tvRenderSchedule(money) {
  const today = bangkokYmd();
  const from = tvSel();
  const out = [];
  let lastMonth = '';
  for (let ymd = from; ymd < tasks.data.end; ymd = addDays(ymd, 1)) {
    const its = tvDayItems(ymd, money).sort((a, b) => (a.all ? -1 : a.s) - (b.all ? -1 : b.s));
    if (!its.length && ymd !== today) continue;
    if (ymd.slice(0, 7) !== lastMonth) {
      const [y, m] = ymdParts(ymd);
      out.push(`<p class="tv-month-banner">${MONTHS_LONG[m - 1]} ${y}</p>`);
      lastMonth = ymd.slice(0, 7);
    }
    const boxes = its.length
      ? its.map((it) => `<button type="button" class="tv-item ${tvLook(it)}" data-tv-kind="${it.kind}" data-tv-open="${tvKeep(it)}"><span class="tv-row1">${tvIcon(it, 14)}<span class="tv-title">${escapeHtml(it.title)}</span></span><span class="tv-when">${it.all ? (it.kind === 'todo' ? 'To-do' : 'All day') : `${tvHm(it.s)}–${tvHm(it.e)}`}${it.amount ? ` · ${it.amount}` : ''}${it.kind === 'note' ? ' · Note' : ''}</span></button>`).join('')
      : '<button type="button" class="tv-item tv-k-empty" data-tv-fab><span class="tv-title">Nothing planned</span><span class="tv-when">Tap + to add a reminder</span></button>';
    out.push(`<section class="tv-day${ymd === today ? ' is-today' : ''}" data-ymd="${ymd}"><button type="button" class="tv-date" data-tv-sday="${ymd}" aria-label="${tvShortDate(ymd)}"><span class="tv-wd">${WEEKDAY_SHORT[weekdayOf(ymd)]}</span><span class="tv-n">${Number(ymd.slice(8))}</span></button><div class="tv-items">${boxes}</div></section>`);
  }
  tv.el.schedule.innerHTML = out.join('');
}

// ---- Month: one continuous scroll ----
// The selected month and the next one (December runs on into January), each
// under its own inline label; a sentinel at the end loads the month after
// that. The header title follows the month on screen.
const TV_MAX_MONTHS = 14;
const tvMonthFirst = (sel, k) => { const [y, m] = ymdParts(sel); return new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 10); };
const tvMonthName = (ymd) => { const [y, m] = ymdParts(ymd); return `${MONTHS_LONG[m - 1]}${y !== ymdParts(bangkokYmd())[0] ? ` ${y}` : ''}`; };
// Month cells show amounts without the baht sign (the baht glyph is the icon).
const tvCellText = (it) => (it.amount ? it.amount.replace('฿', '') : it.title);
function tvRenderMonth(money) {
  const sel = tvSel();
  const key = sel.slice(0, 7);
  const fresh = tv.monthKey !== key;
  if (fresh) { tv.monthKey = key; tv.monthCount = 2; tv.monthTop = key; }
  const today = bangkokYmd();
  const gridEnd = addDays(tvMonthFirst(sel, tv.monthCount), -1);
  let rowStart = mondayOf(tvMonthFirst(sel, 0));
  const sections = [];
  for (let k = 0; k < tv.monthCount; k++) {
    const first = tvMonthFirst(sel, k);
    const last = addDays(tvMonthFirst(sel, k + 1), -1);
    const rows = [];
    do {
      for (let i = 0; i < 7; i++) {
        const ymd = addDays(rowStart, i);
        if (ymd > gridEnd) { rows.push('<span class="tv-mcell is-blank" aria-hidden="true"></span>'); continue; }
        const its = tvDayItems(ymd, money);
        const cls = `${ymd === today ? ' is-today' : ''}${ymd > last ? ' is-next' : ''}`;
        let body = '';
        if (its.length && tv.density === 'titles') body = its.slice(0, 3).map((it) => `<span class="tv-mchip ${tvLook(it)}">${tvIcon(it, 10)}<span class="tv-mchip-t">${escapeHtml(tvCellText(it))}</span></span>`).join('') + (its.length > 3 ? `<span class="tv-more">+${its.length - 3}</span>` : '');
        else if (its.length && tv.density === 'bars') body = `<span class="tv-mbars">${its.slice(0, 4).map((it) => `<i class="tv-dot-${it.done ? 'done' : it.kind}"></i>`).join('')}</span>`;
        else if (its.length) body = `<span class="tv-mdots">${its.slice(0, 4).map((it) => `<i class="tv-dot-${it.done ? 'done' : it.kind}"></i>`).join('')}</span>`;
        rows.push(`<button type="button" class="tv-mcell" data-tv-mday="${ymd}" aria-label="${tvShortDate(ymd)}${its.length ? `, ${its.length} item${its.length === 1 ? '' : 's'}` : ''}"><span class="tv-mn${cls}">${Number(ymd.slice(8))}</span>${body}</button>`);
      }
      rowStart = addDays(rowStart, 7);
    } while (rowStart <= last);
    sections.push(`<h3 class="tv-mlabel" data-tv-month="${first.slice(0, 7)}">${tvMonthName(first)}</h3><div class="tv-mgrid tv-density-${tv.density}">${rows.join('')}</div>`);
  }
  tv.el.month.innerHTML = `<div class="tv-mheads" aria-hidden="true">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span>${x}</span>`).join('')}</div>${sections.join('')}<div class="tv-msentinel" id="tv-msentinel" aria-hidden="true"></div>`;
  if (fresh && !document.getElementById('tab-tasks').hidden) window.scrollTo(0, 0);
  tvWatchMonth();
}
let tvMonthIO = null;
function tvWatchMonth() {
  if (tvMonthIO) { tvMonthIO.disconnect(); tvMonthIO = null; }
  const sentinel = document.getElementById('tv-msentinel');
  if (!sentinel || typeof IntersectionObserver === 'undefined') return;
  tvMonthIO = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) tvMonthMore(); }, { rootMargin: '0px 0px 700px 0px' });
  tvMonthIO.observe(sentinel);
}
// Load the month after the last one shown (a GET for the days not loaded yet).
async function tvMonthMore() {
  if (tv.monthLoading || tv.view !== 'month' || tv.mode !== 'cal' || tv.monthCount >= TV_MAX_MONTHS || !tasks.data) return;
  tv.monthLoading = true;
  const data = tasks.data;
  try {
    const need = tvMonthFirst(tvSel(), tv.monthCount + 1);
    if (data.end < need) {
      const more = await fetchTasksRange(data.end, need);
      if (tasks.data !== data) return;
      const merge = (list, add, id) => { const seen = new Set(list.map(id)); add.forEach((x) => { if (!seen.has(id(x))) list.push(x); }); };
      merge(data.reminders, more.reminders, (r) => r.id);
      merge(data.occurrences, more.occurrences, (o) => `${o.reminder_id}|${o.at}`);
      merge(data.notes, more.notes, (n) => n.id);
      if (Array.isArray(data.events) && Array.isArray(more.events)) merge(data.events, more.events, (e) => `${e.id}|${e.start}`);
      data.end = need;
    }
    tv.monthCount += 1;
    renderTasksView();
  } catch (error) {
    // The sentinel stays; the next scroll tries again.
  } finally {
    tv.monthLoading = false;
  }
}
// The title follows the month whose label last passed under the header.
let tvScrollQueued = false;
window.addEventListener('scroll', () => {
  if (tvScrollQueued || tv.view !== 'month' || tv.mode !== 'cal' || document.getElementById('tab-tasks').hidden) return;
  tvScrollQueued = true;
  requestAnimationFrame(() => {
    tvScrollQueued = false;
    const edge = tv.el.band.getBoundingClientRect().bottom + 1;
    let top = null;
    for (const l of tv.el.month.querySelectorAll('.tv-mlabel')) { if (l.getBoundingClientRect().top <= edge) top = l.dataset.tvMonth; else break; }
    top = top || tv.monthKey;
    if (top && top !== tv.monthTop) { tv.monthTop = top; tvRenderBand(); }
  });
}, { passive: true });

// The Today button shows only while today is off screen: Week and Day watch
// today's date in the strip, Month its cell, Schedule its day.
let tvTodayIO = null;
function tvWatchToday() {
  if (tvTodayIO) { tvTodayIO.disconnect(); tvTodayIO = null; }
  if (tv.mode !== 'cal') { tv.el.today.hidden = true; return; }
  const sel = tvSel();
  const target = tv.view === 'month' ? tv.el.month.querySelector('.tv-mn.is-today')
    : tv.view === 'schedule' ? tv.el.schedule.querySelector('.tv-day.is-today')
      : (tv.view === 'day' && sel !== bangkokYmd()) ? null : tv.el.strip.querySelector('.tv-strip-n.is-today');
  if (!target || typeof IntersectionObserver === 'undefined') { tv.el.today.hidden = false; return; }
  const top = tv.view === 'month' || tv.view === 'schedule' ? Math.round(tv.el.band.getBoundingClientRect().bottom) : 0; // the strip sits inside the sticky band
  tvTodayIO = new IntersectionObserver((es) => { tv.el.today.hidden = es[es.length - 1].isIntersecting; }, { rootMargin: `-${top}px 0px -64px 0px` });
  tvTodayIO.observe(target);
}

// ---- To-dos page ----
const TV_GROUPS = [['Overdue', 'late'], ['Today', ''], ['Tomorrow', ''], ['Later', ''], ['No date', 'muted']];
function tvTodoGroup(r) {
  if (!r.remind_at) return 'No date';
  const ymd = bkkYmdOf(r.remind_at);
  const today = bangkokYmd();
  if (ymd < today || (ymd === today && new Date(r.remind_at) < new Date() && r.repeat === 'none')) return ymd < today ? 'Overdue' : 'Today';
  return ymd === today ? 'Today' : ymd === addDays(today, 1) ? 'Tomorrow' : 'Later';
}
function tvTodoRow(r) {
  const done = r.status === 'done';
  const late = !done && r.remind_at && new Date(r.remind_at) < new Date() && bkkYmdOf(r.remind_at) < bangkokYmd();
  const chips = [];
  if (!done && r.remind_at) chips.push(`<span class="tv-date-chip${late ? ' is-late' : ''}">${tvSvg('bell', 16)}${tvRel(bkkYmdOf(r.remind_at))}, ${bkkTime(r.remind_at)}${r.repeat !== 'none' ? tvSvg('repeat', 16) : ''}</span>`);
  if (!done && tv.todoTab === 'all' && r.category && CATEGORY_LABELS[r.category]) chips.push(`<span class="tv-list-chip">${CATEGORY_LABELS[r.category]}</span>`);
  return `<div class="tv-todo-row${done ? ' is-done' : ''}" data-tv-row="${escapeHtml(r.id)}">
    <button type="button" class="tv-todo-check" role="checkbox" aria-checked="${done}" aria-label="Complete ${escapeHtml(r.title)}" data-tv-check="${escapeHtml(r.id)}">${tvSvg(done ? 'check' : 'circle', 24)}</button>
    <button type="button" class="tv-todo-main" data-tv-edit="${escapeHtml(r.id)}"><span class="tv-todo-title">${escapeHtml(r.title)}</span>${r.details ? `<span class="tv-todo-details">${escapeHtml(r.details)}</span>` : ''}${chips.length ? `<span class="tv-todo-chips">${chips.join('')}</span>` : ''}</button>
  </div>`;
}
function tvRenderTodos() {
  const all = tasks.data.reminders.filter((r) => isMine(r) && !['event', 'bill'].includes(reminderKind(r)));
  const cats = [...new Set(all.map((r) => r.category).filter((c) => c && CATEGORY_LABELS[c]))];
  if (tv.todoTab !== 'all' && !cats.includes(tv.todoTab)) tv.todoTab = 'all';
  const tabs = [['all', 'My to-dos'], ...cats.map((c) => [c, CATEGORY_LABELS[c]])];
  tv.el.tabs.hidden = false;
  tv.el.tabs.innerHTML = tabs.map(([id, label]) => `<button type="button" role="tab" class="tv-todo-tab" aria-selected="${tv.todoTab === id}" data-tv-tab="${id}">${label}</button>`).join('');
  const inTab = all.filter((r) => tv.todoTab === 'all' || r.category === tv.todoTab);
  let open = inTab.filter((r) => r.status === 'open').sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  const done = inTab.filter((r) => r.status === 'done');
  const heading = tabs.find(([id]) => id === tv.todoTab)[1];
  let rows = '';
  if (tv.sortDate) {
    open = open.slice().sort((a, b) => (a.remind_at ? new Date(a.remind_at) : Infinity) - (b.remind_at ? new Date(b.remind_at) : Infinity));
    rows = TV_GROUPS.map(([label, tone]) => {
      const g = open.filter((r) => tvTodoGroup(r) === label);
      return g.length ? `<p class="tv-group-label${tone ? ` is-${tone}` : ''}">${label}</p>${g.map(tvTodoRow).join('')}` : '';
    }).join('');
  } else rows = open.map(tvTodoRow).join('');
  const tip = tv.tip && open.length ? '<div class="tv-tip" role="note"><span><strong>Tip:</strong> swipe a to-do right to complete it. Undo is in the message that follows.</span><button type="button" class="tv-tip-ok" data-tv-tip>Got it</button></div>' : '';
  const empty = `<div class="tv-empty-state"><img src="img/muek-96.png" alt="Muek the octopus" width="160" height="136"><p class="tv-empty-title">No to-dos yet</p><p class="tv-empty-sub">Tap + to add one. To-dos with a time also show on your calendar.</p></div>`;
  const doneBlock = done.length ? `<div class="tv-done"><button type="button" class="tv-done-toggle" aria-expanded="${tv.doneOpen}" data-tv-done>${tvSvg(tv.doneOpen ? 'up' : 'down', 20)}Completed (${done.length})</button>${tv.doneOpen ? done.map(tvTodoRow).join('') : ''}</div>` : '';
  tv.el.todos.innerHTML = `<div class="tv-todo-head"><h2 class="tv-todo-h">${escapeHtml(heading)}</h2><button type="button" class="tv-sort" data-tv-sort aria-label="Sort: ${tv.sortDate ? 'Date' : 'My order'}">${tvSvg('sort', 16)}${tv.sortDate ? 'Date' : 'My order'}</button></div>
    ${tip}${open.length ? `<div class="tv-todo-list">${rows}</div>` : empty}${doneBlock}`;
}

// ---- Render all ----
function renderTasksView() {
  if (!tasks.data) return;
  if (tv.moneyFor !== tasks.data) {
    tv.moneyFor = tasks.data;
    cachedGet(`/recurring/${lineUserId}`).then((r) => { tv.money = Array.isArray(r.recurring) ? r.recurring : []; renderTasksView(); }).catch(() => { tv.money = []; });
  }
  tv.items = new Map();
  tv.multi = tvBuildMulti();
  const money = tvMoneyDays();
  const days = tvDays();
  const cal = tv.mode === 'cal';
  tvRenderBand();
  tvRenderMini(money);
  tvRenderStrip(days, money);
  tvRenderLegend();
  tv.el.tabs.hidden = cal;
  tv.el.cal.hidden = !cal;
  tv.el.todos.hidden = cal;
  tv.el.schedule.hidden = !cal || tv.view !== 'schedule';
  tv.el.week.hidden = !cal || !(tv.view === 'week' || tv.view === 'day');
  tv.el.month.hidden = !cal || tv.view !== 'month';
  if (!cal) { tvRenderTodos(); tvWatchToday(); return; }
  if (tv.view === 'schedule') tvRenderSchedule(money);
  else if (tv.view === 'month') tvRenderMonth(money);
  else tvRenderGrid(days, money);
  tvRenderBand();
  tvWatchToday();
}

function setTasksView(view) {
  tv.view = TV_VIEW_NAMES[view] ? view : 'week';
  tv.mode = 'cal';
  tv.miniOpen = false;
  tv.monthKey = null; // Month starts fresh: this month and the next, scrolled to the top
  if (tv.view !== 'day') tvSave('tasksView', tv.view);
  tvSave('tasksMode', 'cal');
  renderTasksView();
}
function tvSetMode(mode) {
  tv.mode = mode;
  tv.miniOpen = false;
  tvSave('tasksMode', mode);
  closeTvMenu();
  renderTasksView();
  window.scrollTo(0, 0);
  tv.scrolled = '';
  if (mode === 'cal') renderTasksView();
}

// tasks.js draws its (hidden) day List; every redraw also redraws the views.
const tvBaseRenderTasks = renderTasks;
// eslint-disable-next-line no-func-assign
renderTasks = function renderTasksWithViews(...args) {
  const out = tvBaseRenderTasks(...args);
  renderTasksView();
  return out;
};

// Moving through time: Week by a week, Day by a day, Month by a month.
function tvShift(dir) {
  const sel = tvSel();
  let next;
  if (tv.view === 'month') { const [y, m] = ymdParts(sel); next = new Date(Date.UTC(y, m - 1 + dir, 1)).toISOString().slice(0, 10); } else next = addDays(sel, (tv.view === 'day' ? 1 : 7) * dir);
  selectDay(next);
}

// ---- View menu (popover under the capsule) ----
function closeTvMenu() { tv.el.menu.hidden = true; tv.el.viewBtn.setAttribute('aria-expanded', 'false'); }
function openTvMenu() {
  const views = [['schedule', 'Schedule', 'vschedule'], ['week', 'Week', 'vweek'], ['month', 'Month', 'vmonth']];
  const item = (on, inner, attr) => `<button type="button" role="menuitemradio" aria-checked="${on}" class="tv-menu-item${on ? ' is-on' : ''}" ${attr}><span class="tv-menu-check">${on ? tvSvg('check', 20) : ''}</span>${inner}</button>`;
  let html = views.map(([k, label, icon]) => item(tv.view === k, `${tvSvg(icon, 20)}${label}`, `data-tv-view="${k}"`)).join('');
  if (tv.view === 'month') {
    html += '<div class="tv-menu-rule"></div><p class="tv-menu-label">Each day shows</p>';
    html += TV_DENSITY.map(([k, label, sub]) => {
      const sample = k === 'dots' ? '<i style="width:6px;height:6px"></i>' : k === 'bars' ? '<i style="width:18px;height:4px"></i><i style="width:18px;height:4px"></i>' : '<i style="width:18px;height:6px"></i><i style="width:18px;height:6px"></i>';
      return item(tv.density === k, `<span class="tv-menu-sample" aria-hidden="true">${sample}</span><span class="tv-menu-text"><span>${label}</span><span class="tv-menu-sub">${sub}</span></span>`, `data-tv-density="${k}"`);
    }).join('');
  }
  tv.el.menu.innerHTML = `<button type="button" class="tv-pop-scrim" data-tv-close aria-label="Close menu"></button><div class="tv-pop" role="menu" aria-label="View">${html}</div>`;
  tv.el.menu.hidden = false;
  tv.el.viewBtn.setAttribute('aria-expanded', 'true');
  tv.el.menu.querySelector('[aria-checked="true"]')?.focus();
}
tv.el.menu.addEventListener('click', (e) => {
  const v = e.target.closest('[data-tv-view]');
  const d = e.target.closest('[data-tv-density]');
  if (v) { closeTvMenu(); setTasksView(v.dataset.tvView); return; }
  if (d) { tv.density = d.dataset.tvDensity; tvSave('tasksDensity', tv.density); closeTvMenu(); renderTasksView(); return; }
  if (e.target.closest('[data-tv-close]')) closeTvMenu();
});
tv.el.menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeTvMenu(); tv.el.viewBtn.focus(); } });
tv.el.viewBtn.addEventListener('click', () => (tv.el.menu.hidden ? openTvMenu() : closeTvMenu()));

// ---- Burger drawer ----
const TV_FILTERS = [['yours', 'Yours', 'Events, reminders, to-dos and notes'], ['money', 'Money dates', 'Bills, salary, budget dates'], ['cal', 'Google Calendar', 'Read only']];
function renderTvDrawer() {
  document.getElementById('tasks-drawer-filters').innerHTML = TV_FILTERS.map(([k, label, sub]) => `<button type="button" class="tasks-drawer-row tv-filter tv-filter-${k}" role="checkbox" aria-checked="${tv.show[k] !== false}" data-tv-show="${k}"><span class="tv-box">${tv.show[k] !== false ? tvSvg('check', 16, 3) : ''}</span><span class="tv-filter-text"><span>${label}</span><span class="tv-filter-sub">${sub}</span></span></button>`).join('');
}
function openTvDrawer() { renderTvDrawer(); tv.el.drawer.hidden = false; tv.el.drawer.querySelector('[data-tv-show]').focus(); }
function closeTvDrawer() { tv.el.drawer.hidden = true; document.getElementById('tasks-menu-button').focus(); }
document.getElementById('tasks-menu-button').addEventListener('click', openTvDrawer);
tv.el.drawer.addEventListener('click', (e) => {
  if (e.target.closest('[data-drawer-close]')) { closeTvDrawer(); return; }
  const f = e.target.closest('[data-tv-show]');
  if (!f) return;
  const k = f.dataset.tvShow;
  tv.show[k] = tv.show[k] === false;
  tvSave('tasksShow2', JSON.stringify(tv.show));
  renderTvDrawer();
  tv.el.drawer.querySelector(`[data-tv-show="${k}"]`).focus();
  if (tv.mode !== 'cal') tvSetMode('cal'); else renderTasksView();
});
tv.el.drawer.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTvDrawer(); });
document.getElementById('tasks-drawer-look').addEventListener('click', () => {
  tv.el.drawer.hidden = true;
  tv.legend = true;
  tvSave('tasksLegendHidden', '');
  if (tv.mode !== 'cal') tvSetMode('cal'); else renderTasksView();
});
document.getElementById('tasks-drawer-settings').addEventListener('click', () => { tv.el.drawer.hidden = true; switchTab('settings'); });

// ---- + speed dial ----
function closeTvFab() { tv.el.fab.hidden = true; }
function openTvFab() {
  const items = [['note', 'Note', 'note'], ['bill', 'Bill to pay', 'bill'], ['todo', 'To-do', 'todo'], ['reminder', 'Reminder', 'bell']];
  tv.el.fab.innerHTML = `<button type="button" class="tv-pop-scrim is-dim" data-tv-close aria-label="Close menu"></button>
    <div class="tv-fab-col">${items.map(([k, label, icon], i) => `<button type="button" class="tv-fab-item${i === items.length - 1 ? ' is-primary' : ''}" data-tv-add="${k}">${tvSvg(icon, 24)}${label}</button>`).join('')}
    <button type="button" class="tv-fab-close" data-tv-close aria-label="Close" aria-expanded="true">${tvSvg('x', 24)}</button></div>`;
  tv.el.fab.hidden = false;
  tv.el.fab.querySelector('.tv-fab-item').focus();
}
function tvOpenBill() {
  openTaskModal(null);
  t.title.value = 'Pay ';
  t.timeInput.value = '09:00';
  if (!t.dateInput.value) t.dateInput.value = tvSel() < bangkokYmd() ? bangkokYmd() : tvSel();
  t.repeat.value = 'monthly';
  setRepeatMode('repeat');
  setImportance(1);
  setTimeout(() => { t.title.focus(); t.title.setSelectionRange(4, 4); }, 60);
}
tv.el.fab.addEventListener('click', (e) => {
  const a = e.target.closest('[data-tv-add]');
  if (e.target.closest('[data-tv-close]')) { closeTvFab(); return; }
  if (!a) return;
  closeTvFab();
  const k = a.dataset.tvAdd;
  if (k === 'note') openNoteModal(null);
  else if (k === 'bill') tvOpenBill();
  else if (k === 'todo') openTvQuickAdd({});
  else openTvQuickAdd({ time: '09:00', ymd: tvSel() < bangkokYmd() ? bangkokYmd() : tvSel() });
});
tv.el.fab.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTvFab(); });
// The + on Tasks: the speed dial on the calendar, a new to-do on the To-dos page.
// eslint-disable-next-line no-func-assign
openTasksAddMenu = function openTasksAddMenuFinal() {
  if (tv.mode === 'todos') openTvQuickAdd({ category: tv.todoTab !== 'all' ? tv.todoTab : null });
  else openTvFab();
};

// ---- Item detail page ----
const TV_PINGS = [[0], [0, 30, 90], [0, 15, 45, 90, 180]];
const TV_PING_SUB = ['Once, with Done and Snooze buttons', 'Important: follows up at +30 and +90 min until Done', 'Urgent: follows up at +15, +45, +90 and +180 min until Done'];
let tvDetailItem = null;
function tvRow(icon, main, sub) { return `<div class="tv-drow"><span class="tv-drow-icon">${tvSvg(icon, 20)}</span><span class="tv-drow-text"><span class="tv-drow-main">${escapeHtml(main)}</span>${sub ? `<span class="tv-drow-sub">${escapeHtml(sub)}</span>` : ''}</span></div>`; }
function openTvDetail(it) {
  tvDetailItem = it;
  const rows = [];
  const actions = [];
  let editable = false;
  let when = tvWhen(it);
  const r = it.r ? (tasks.data.reminders.find((x) => x.id === it.r.id) || it.r) : null;
  if (it.amount) rows.push(tvRow('coins', it.amount, it.kind === 'income' ? 'Expected income' : 'Amount'));
  if (it.kind === 'reminder' || it.kind === 'todo') {
    editable = isMine(r);
    if (r.details) rows.push(tvRow('note', r.details, 'Details'));
    if (r.category && CATEGORY_LABELS[r.category]) rows.push(tvRow('tag', CATEGORY_LABELS[r.category], 'List'));
    if (r.repeat !== 'none') rows.push(tvRow('repeat', REPEAT_LABELS[r.repeat], 'Repeats'));
    if (it.kind === 'reminder') rows.push(tvRow('bell', `Pings at ${TV_PINGS[r.importance || 0].map((o) => tvHm((it.s + o) % 1440)).join(' · ')}`, TV_PING_SUB[r.importance || 0]));
    if (it.kind === 'todo') when = 'To-do · no time';
    const done = it.kind === 'reminder' ? it.done : r.status === 'done';
    if (editable) {
      if (it.kind === 'reminder') actions.push(...(done ? [['Reopen', true, 'reopen']] : [['Snooze 15 min', false, 'snooze'], ['Done', true, 'done']]));
      else actions.push(['Open in To-dos', false, 'todos'], [done ? 'Mark not done' : 'Mark done', true, done ? 'reopen' : 'done']);
    }
  } else if (it.kind === 'gcal') {
    rows.push(tvRow('gcal', 'Google Calendar', 'Read only. Edit it in Google Calendar.'));
  } else if (it.kind === 'event') {
    // Events are never ticked done and never late: no Done or Snooze here.
    if (r.details) rows.push(tvRow('note', r.details, 'Notes'));
    if (r.list_name) rows.push(tvRow('tag', r.list_name, 'List'));
    if (r.repeat && r.repeat !== 'none') rows.push(tvRow('repeat', REPEAT_LABELS[r.repeat], 'Repeats'));
    if (r.alert_minutes !== null && r.alert_minutes !== undefined) rows.push(tvRow('bell', r.alert_minutes === 0 ? 'At the time of the event' : r.alert_minutes > 0 ? `${r.alert_minutes} min before` : `${-r.alert_minutes} min after`, 'Alert'));
  } else if (it.kind === 'note') {
    editable = true;
    when = `${tvShortDate(it.ymd)} · note`;
    rows.push(tvRow('note', it.n.body, 'Note'));
  } else if (it.kind === 'bill' || it.kind === 'income') {
    const rule = it.rule;
    if (rule.categories?.name) rows.push(tvRow('tag', rule.categories.name, 'Category'));
    const day = Number(it.ymd.slice(8));
    rows.push(tvRow('repeat', { monthly: `Monthly on day ${day}`, weekly: `Weekly on ${TV_WDL[weekdayOf(it.ymd)]}`, yearly: 'Every year' }[rule.frequency] || 'Repeats', rule.track_only ? 'Subscription you track' : 'Logged for you on the day'));
    const ps = rule.pay_status;
    if (it.kind === 'bill' && ps && it.ymd.slice(0, 7) === String(ps.period).slice(0, 7)) {
      rows.push(tvRow('wallet', ps.paid ? 'Paid this month' : `Pay by ${tvShortDate(ps.end)}`, ps.overdue && !ps.paid ? 'Overdue' : 'Pay window'));
      actions.push(['Open in Budgets', false, 'budgets'], [ps.paid ? 'Mark unpaid' : 'Mark paid', true, 'paid']);
    } else actions.push(['Open in Budgets', true, 'budgets']);
  } else if (it.kind === 'budget') {
    rows.push(tvRow('wallet', `Your budget cycle starts on day ${it.cycle}`, 'Budgets reset for the new cycle'));
    actions.push(['Open Budgets', true, 'budgets']);
  }
  tv.el.detail.innerHTML = `<div class="tv-page-top"><button type="button" class="tv-round" data-tv-dclose aria-label="Close">${tvSvg('x', 24)}</button>
      ${editable ? `<span class="tv-page-caps"><button type="button" data-tv-dedit aria-label="Edit">${tvSvg('pencil', 20)}</button>${it.kind === 'reminder' || it.kind === 'todo' ? `<button type="button" data-tv-dmore aria-label="More actions">${tvSvg('more', 20)}</button>` : ''}</span>` : ''}</div>
    <div class="tv-page-body">
      <div class="tv-dhead"><span class="tv-swatch ${tvLook(it)}"></span><div><h2 class="tv-dtitle${it.done ? ' is-done' : ''}" id="tasks-detail-title">${escapeHtml(it.title)}</h2><span class="tv-dwhen">${escapeHtml(when)}</span></div></div>
      <div class="tv-drows">${rows.join('')}</div>
    </div>
    ${actions.length ? `<div class="tv-dbar">${actions.map(([label, primary, act]) => `<button type="button" class="tv-dbtn${primary ? ' is-primary' : ''}" data-tv-act="${act}">${label}</button>`).join('')}</div>` : ''}`;
  tv.el.detail.hidden = false;
  tv.el.detail.querySelector('[data-tv-dclose]').focus();
}
function closeTvDetail() { tv.el.detail.hidden = true; tvDetailItem = null; }
async function tvDetailAction(act) {
  const it = tvDetailItem;
  if (!it) return;
  closeTvDetail();
  try {
    if (act === 'done' || act === 'reopen') {
      await apiRequest(`/reminders/${lineUserId}/${it.id}/${act}`, { method: 'POST' });
      showToast({ title: act === 'done' ? (it.kind === 'todo' ? '1 to-do completed' : 'Marked done') : 'Reopened', undo: async () => { await apiRequest(`/reminders/${lineUserId}/${it.id}/${act === 'done' ? 'reopen' : 'done'}`, { method: 'POST' }); await reloadTasks(); } });
      await reloadTasks();
    } else if (act === 'snooze') {
      await apiRequest(`/reminders/${lineUserId}/${it.id}/snooze`, { method: 'POST', body: JSON.stringify({ minutes: 15 }) });
      showToast({ title: 'Snoozed until 15 min from now' });
      await reloadTasks();
    } else if (act === 'todos') tvSetMode('todos');
    else if (act === 'budgets') switchTab('budgets');
    else if (act === 'paid') {
      const paid = !it.rule.pay_status.paid;
      await apiRequest(`/recurring/${lineUserId}/${it.rule.id}/paid`, { method: 'PATCH', body: JSON.stringify({ paid }) });
      showToast({ title: paid ? `Paid: ${it.title}` : `Marked unpaid: ${it.title}` });
      tv.moneyFor = null;
      renderTasksView();
    }
  } catch (error) {
    showError(plainError(error));
  }
}
tv.el.detail.addEventListener('click', (e) => {
  if (e.target.closest('[data-tv-dclose]')) { closeTvDetail(); return; }
  const it = tvDetailItem;
  if (e.target.closest('[data-tv-dedit]') && it) {
    closeTvDetail();
    if (it.kind === 'note') openNoteModal(it.n);
    else openTaskModal(tasks.data.reminders.find((x) => x.id === it.id) || it.r);
    return;
  }
  if (e.target.closest('[data-tv-dmore]') && it) {
    openActionSheet({ title: it.title, actions: [
      { icon: 'pencil', title: 'Edit', hint: 'Title, time, repeat, how hard to remind', run: () => { closeTvDetail(); openTaskModal(tasks.data.reminders.find((x) => x.id === it.id) || it.r); } },
      { icon: 'trash', title: 'Delete', hint: 'Removes it and its LINE reminders', danger: true, run: async () => {
        if (!(await confirmAction(`Delete "${it.title}"?`, 'Delete'))) return;
        closeTvDetail();
        await apiRequest(`/reminders/${lineUserId}/${it.id}`, { method: 'DELETE' });
        showToast({ title: `Deleted: ${it.title}` });
        await reloadTasks();
      } },
    ] });
    return;
  }
  const a = e.target.closest('[data-tv-act]');
  if (a) tvDetailAction(a.dataset.tvAct);
});
tv.el.detail.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTvDetail(); });

// ---- Quick add (to-do or reminder) with the date and time sheet ----
const TV_LEVELS = [['Normal', 'One LINE ping, with Done and Snooze 15 min.'], ['Important', 'Pings at the time, then +30 and +90 min, until you tap Done.'], ['Urgent', 'Pings at the time, then +15, +45, +90 and +180 min, until you tap Done. For rent, card payments and anything with a late fee.']];
const TV_TIMES = [null, '09:00', '12:00', '18:00'];
let tvQ = null; // { title, details, showDetails, ymd, time, repeat, importance, category }
let tvDs = null; // date sheet draft { ymd, month, time, repeat, importance }
const tvEl = { qa: document.getElementById('tasks-qa'), ds: document.getElementById('tasks-ds'), rp: document.getElementById('tasks-rp') };

// Reads a date and time out of the typed title ("call mom fri 9am").
function tvParse(text) {
  const out = {};
  let s = ` ${(text || '').toLowerCase()} `;
  let m = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (m) { let h = Number(m[1]) % 12; if (m[3] === 'pm') h += 12; out.time = `${String(h).padStart(2, '0')}:${m[2] || '00'}`; s = s.replace(m[0], ' '); } else { m = s.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/); if (m) out.time = `${m[1].padStart(2, '0')}:${m[2]}`; }
  const today = bangkokYmd();
  if (/\btoday\b|วันนี้/.test(s)) out.ymd = today;
  else if (/\b(tomorrow|tmr)\b|พรุ่งนี้/.test(s)) out.ymd = addDays(today, 1);
  else {
    const W = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    for (let n = 0; n < 7; n++) {
      if (new RegExp(`\\b${W[n]}[a-z]*\\b`).test(s)) { let d = addDays(today, 1); while (weekdayOf(d) !== n) d = addDays(d, 1); out.ymd = d; break; }
    }
  }
  return out;
}
function tvRepeatLabel(rep, ymd) {
  const d = ymd || bangkokYmd();
  return { none: 'Does not repeat', daily: 'Every day', weekdays: 'Weekdays (Mon – Fri)', weekly: `Every week on ${TV_WDL[weekdayOf(d)]}`, monthly: `Every month on day ${Number(d.slice(8))}` }[rep];
}
function openTvQuickAdd({ ymd = null, time = null, category = null } = {}) {
  tvQ = { title: '', details: '', showDetails: false, ymd, time, repeat: 'none', importance: 0, category };
  renderTvQuickAdd();
  tvEl.qa.hidden = false;
  tvEl.qa.querySelector('#tv-qa-title').focus();
}
function closeTvQuickAdd() { tvEl.qa.hidden = true; tvQ = null; }
function renderTvQuickAdd(focusKeep) {
  const q = tvQ;
  const pf = tvParse(q.title);
  const found = [];
  if (pf.ymd && pf.ymd !== q.ymd) found.push([tvRel(pf.ymd), 'ymd']);
  if (pf.time && pf.time !== q.time) found.push([pf.time, 'time']);
  const dateLabel = q.ymd || q.time ? `${tvRel(q.ymd || bangkokYmd())}${q.time ? `, ${q.time}` : ''}${q.repeat !== 'none' ? ' · repeats' : ''}` : '';
  tvEl.qa.innerHTML = `<button type="button" class="tv-sheet-scrim" data-tv-qclose aria-label="Close"></button>
  <div class="tv-sheet tv-qa" role="dialog" aria-label="New to-do or reminder"><span class="tv-handle" aria-hidden="true"></span>
    <label class="tv-qa-field"><span class="sr-only">To-do</span><input type="text" id="tv-qa-title" maxlength="200" placeholder="Try: call the bank fri 9am" value="${escapeHtml(q.title)}" autocomplete="off" enterkeyhint="done"></label>
    ${q.showDetails ? `<label class="tv-qa-field is-details"><span class="sr-only">Details</span><input type="text" id="tv-qa-details" maxlength="1000" placeholder="Add details" value="${escapeHtml(q.details)}" autocomplete="off"></label>` : ''}
    ${found.length ? `<div class="tv-found" aria-live="polite"><span class="tv-found-label">${tvSvg('sparkles', 16)}Muek found</span>${found.map(([label, k]) => `<button type="button" class="tv-found-chip" data-tv-found="${k}">+ ${escapeHtml(label)}</button>`).join('')}<button type="button" class="tv-found-all" data-tv-found="all">Apply all</button></div>` : ''}
    ${dateLabel ? `<span class="tv-qa-date">${tvSvg(q.time ? 'bell' : 'clock', 18)}${escapeHtml(dateLabel)}<button type="button" class="tv-qa-x" data-tv-qclear aria-label="Remove date">${tvSvg('x', 18)}</button></span>` : ''}
    <p class="tv-qa-error" id="tv-qa-error" role="alert" hidden></p>
    <div class="tv-qa-bar">
      <button type="button" class="tv-qa-tool" data-tv-qdetails aria-pressed="${q.showDetails}" aria-label="Add details">${tvSvg('details', 22)}</button>
      <button type="button" class="tv-qa-tool" data-tv-qdate aria-label="Date and time">${tvSvg('clock', 22)}</button>
      <span class="tv-qa-gap"></span>
      <button type="button" class="tv-qa-save" id="tv-qa-save" data-tv-qsave aria-disabled="${!q.title.trim()}">Save</button>
    </div>
  </div>`;
  if (focusKeep) {
    const inp = tvEl.qa.querySelector(focusKeep);
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  }
}
async function tvSaveQuickAdd() {
  const q = tvQ;
  if (!q || !q.title.trim()) return;
  const err = tvEl.qa.querySelector('#tv-qa-error');
  const remindAt = q.time ? toRemindAt(q.ymd || bangkokYmd(), q.time) : (q.ymd ? toRemindAt(q.ymd, '09:00') : null);
  if (remindAt && new Date(remindAt) < new Date() && q.repeat === 'none') { err.textContent = 'That time has passed. Pick a later one.'; err.hidden = false; return; }
  const body = { title: q.title.trim(), details: q.details.trim() || null, category: q.category || null, importance: remindAt ? q.importance : 0, repeat: remindAt ? q.repeat : 'none', remind_at: remindAt };
  const save = tvEl.qa.querySelector('#tv-qa-save');
  save.disabled = true;
  try {
    await apiRequest(`/reminders/${lineUserId}`, { method: 'POST', body: JSON.stringify(body) });
    closeTvQuickAdd();
    showToast({ title: remindAt ? `Reminder set for ${bkkTime(remindAt)}${bkkYmdOf(remindAt) !== bangkokYmd() ? `, ${tvShortDate(bkkYmdOf(remindAt))}` : ''}` : 'To-do added' });
    await reloadTasks();
  } catch (error) {
    err.textContent = plainError(error);
    err.hidden = false;
    save.disabled = false;
  }
}
tvEl.qa.addEventListener('input', (e) => {
  if (!tvQ) return;
  if (e.target.id === 'tv-qa-title') { tvQ.title = e.target.value; renderTvQuickAdd('#tv-qa-title'); }
  if (e.target.id === 'tv-qa-details') tvQ.details = e.target.value;
});
tvEl.qa.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTvQuickAdd(); if (e.key === 'Enter' && e.target.id === 'tv-qa-title') { e.preventDefault(); tvSaveQuickAdd(); } });
tvEl.qa.addEventListener('click', (e) => {
  const q = tvQ;
  if (!q) return;
  if (e.target.closest('[data-tv-qclose]')) { closeTvQuickAdd(); return; }
  if (e.target.closest('[data-tv-qsave]')) { tvSaveQuickAdd(); return; }
  if (e.target.closest('[data-tv-qdetails]')) { q.showDetails = !q.showDetails; renderTvQuickAdd(q.showDetails ? '#tv-qa-details' : '#tv-qa-title'); return; }
  if (e.target.closest('[data-tv-qclear]')) { Object.assign(q, { ymd: null, time: null, repeat: 'none' }); renderTvQuickAdd(); return; }
  if (e.target.closest('[data-tv-qdate]')) { openTvDateSheet(); return; }
  const f = e.target.closest('[data-tv-found]');
  if (f) {
    const pf = tvParse(q.title);
    if ((f.dataset.tvFound === 'ymd' || f.dataset.tvFound === 'all') && pf.ymd) q.ymd = pf.ymd;
    if ((f.dataset.tvFound === 'time' || f.dataset.tvFound === 'all') && pf.time) { q.time = pf.time; if (!q.ymd) q.ymd = bangkokYmd(); }
    renderTvQuickAdd();
  }
});

function openTvDateSheet() {
  const ymd = tvQ.ymd || bangkokYmd();
  tvDs = { ymd, month: `${ymd.slice(0, 8)}01`, time: tvQ.time, repeat: tvQ.repeat, importance: tvQ.importance };
  renderTvDateSheet();
  tvEl.ds.hidden = false;
  tvEl.ds.querySelector('[data-tv-dscancel]').focus();
}
function renderTvDateSheet() {
  const d = tvDs;
  const [y, m] = ymdParts(d.month);
  const lead = (weekdayOf(d.month) + 6) % 7;
  const today = bangkokYmd();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span class="tv-ds-cell" aria-hidden="true"></span>');
  for (let n = 1; n <= tvMonthLen(y, m); n++) {
    const ymd = `${d.month.slice(0, 8)}${String(n).padStart(2, '0')}`;
    const cls = ymd === d.ymd ? ' is-sel' : ymd === today ? ' is-today' : '';
    cells.push(`<button type="button" class="tv-ds-cell" data-tv-dsday="${ymd}" aria-pressed="${ymd === d.ymd}" aria-label="${tvShortDate(ymd)}"${ymd < today ? ' disabled' : ''}><span class="tv-ds-n${cls}">${n}</span></button>`);
  }
  const canPrev = d.month > `${today.slice(0, 8)}01`;
  tvEl.ds.innerHTML = `<div class="tv-sheet-scrim" aria-hidden="true"></div>
  <div class="tv-sheet tv-ds" role="dialog" aria-label="Date and time"><span class="tv-handle" aria-hidden="true"></span>
    <div class="tv-ds-top"><button type="button" class="tv-ds-link" data-tv-dscancel>Cancel</button><span class="tv-ds-title">Date and time</span><button type="button" class="tv-ds-link is-done" data-tv-dsdone>Done</button></div>
    <div class="tv-ds-month"><span class="tv-ds-mname">${MONTHS_LONG[m - 1]} ${y} <span>${y + 543} BE</span></span><span class="tv-ds-nav"><button type="button" class="tv-ds-arrow" data-tv-dsmove="-1" aria-label="Previous month"${canPrev ? '' : ' disabled'}>${tvSvg('left', 20)}</button><button type="button" class="tv-ds-arrow" data-tv-dsmove="1" aria-label="Next month">${tvSvg('right', 20)}</button></span></div>
    <div class="tv-ds-heads" aria-hidden="true">${['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((x) => `<span>${x}</span>`).join('')}</div>
    <div class="tv-ds-grid">${cells.join('')}</div>
    <button type="button" class="tv-ds-row" data-tv-dstime><span>${d.time ? `Time · ${d.time}` : 'Set time'}</span><span class="tv-ds-hint">${d.time ? 'Becomes a reminder' : 'No time: stays a to-do'}</span></button>
    ${d.time ? `<div class="tv-ds-levels"><span class="tv-ds-label">Remind me in LINE · how hard</span><div class="tv-pills" role="radiogroup" aria-label="Importance">${TV_LEVELS.map(([l], i) => `<button type="button" role="radio" class="tv-pill" aria-checked="${d.importance === i}" data-tv-dslevel="${i}">${l}</button>`).join('')}</div><span class="tv-ds-hint">${TV_LEVELS[d.importance][1]}</span></div>` : ''}
    ${d.time ? `<button type="button" class="tv-ds-row is-last" data-tv-dsrepeat><span>${tvRepeatLabel(d.repeat, d.ymd)}</span>${tvSvg('right', 20)}</button>` : '<div class="tv-ds-pad"></div>'}
  </div>`;
}
tvEl.ds.addEventListener('click', (e) => {
  const d = tvDs;
  if (!d) return;
  if (e.target.closest('[data-tv-dscancel]')) { tvEl.ds.hidden = true; tvDs = null; return; }
  if (e.target.closest('[data-tv-dsdone]')) {
    Object.assign(tvQ, { ymd: d.ymd, time: d.time, repeat: d.time ? d.repeat : 'none', importance: d.time ? d.importance : 0 });
    tvEl.ds.hidden = true; tvDs = null; renderTvQuickAdd('#tv-qa-title'); return;
  }
  const day = e.target.closest('[data-tv-dsday]');
  if (day) { d.ymd = day.dataset.tvDsday; renderTvDateSheet(); return; }
  const mv = e.target.closest('[data-tv-dsmove]');
  if (mv) { const [y, m] = ymdParts(d.month); d.month = new Date(Date.UTC(y, m - 1 + Number(mv.dataset.tvDsmove), 1)).toISOString().slice(0, 10); renderTvDateSheet(); return; }
  if (e.target.closest('[data-tv-dstime]')) { d.time = TV_TIMES[(TV_TIMES.indexOf(d.time) + 1) % TV_TIMES.length]; renderTvDateSheet(); return; }
  const lv = e.target.closest('[data-tv-dslevel]');
  if (lv) { d.importance = Number(lv.dataset.tvDslevel); renderTvDateSheet(); return; }
  if (e.target.closest('[data-tv-dsrepeat]')) openTvRepeat();
});
tvEl.ds.addEventListener('keydown', (e) => { if (e.key === 'Escape') { tvEl.ds.hidden = true; tvDs = null; } });
function openTvRepeat() {
  const opts = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];
  tvEl.rp.innerHTML = `<div class="tv-page-top tv-rp-top"><button type="button" class="tv-round" data-tv-rpclose aria-label="Close">${tvSvg('x', 24)}</button><span class="tv-rp-title">Repeat</span><span></span></div>
    <div class="tv-rp-list" role="radiogroup" aria-label="Repeat">${opts.map((k) => `<button type="button" role="radio" class="tv-rp-opt${tvDs.repeat === k ? ' is-on' : ''}" aria-checked="${tvDs.repeat === k}" data-tv-rp="${k}">${tvRepeatLabel(k, tvDs.ymd)}${tvDs.repeat === k ? tvSvg('check', 20) : ''}</button>`).join('')}</div>`;
  tvEl.rp.hidden = false;
  tvEl.rp.querySelector('[aria-checked="true"]').focus();
}
tvEl.rp.addEventListener('click', (e) => {
  if (e.target.closest('[data-tv-rpclose]')) { tvEl.rp.hidden = true; return; }
  const o = e.target.closest('[data-tv-rp]');
  if (o && tvDs) { tvDs.repeat = o.dataset.tvRp; tvEl.rp.hidden = true; renderTvDateSheet(); }
});
tvEl.rp.addEventListener('keydown', (e) => { if (e.key === 'Escape') tvEl.rp.hidden = true; });

// ---- To-dos page actions ----
async function tvToggleTodo(id, { toast = true } = {}) {
  const r = tasks.data.reminders.find((x) => x.id === id);
  if (!r) return;
  const act = r.status === 'done' ? 'reopen' : 'done';
  const row = tv.el.todos.querySelector(`[data-tv-row="${CSS.escape(id)}"]`);
  if (row) row.classList.toggle('is-done', act === 'done');
  try {
    await apiRequest(`/reminders/${lineUserId}/${id}/${act}`, { method: 'POST' });
    if (toast) showToast({ title: act === 'done' ? '1 to-do completed' : 'Moved back to the list', undo: async () => { await apiRequest(`/reminders/${lineUserId}/${id}/${act === 'done' ? 'reopen' : 'done'}`, { method: 'POST' }); await reloadTasks(); } });
  } catch (error) {
    showError(plainError(error));
  }
  await reloadTasks();
}
tv.el.todos.addEventListener('click', (e) => {
  if (tv.swiped) { tv.swiped = false; return; }
  const c = e.target.closest('[data-tv-check]');
  if (c) { tvToggleTodo(c.dataset.tvCheck); return; }
  const ed = e.target.closest('[data-tv-edit]');
  if (ed) { const r = tasks.data.reminders.find((x) => x.id === ed.dataset.tvEdit); if (r) openTaskModal(r); return; }
  if (e.target.closest('[data-tv-sort]')) { tv.sortDate = !tv.sortDate; tvSave('tasksSortDate', tv.sortDate ? '1' : ''); renderTasksView(); return; }
  if (e.target.closest('[data-tv-done]')) { tv.doneOpen = !tv.doneOpen; renderTasksView(); return; }
  if (e.target.closest('[data-tv-tip]')) { tv.tip = false; tvSave('tasksTipHidden', '1'); renderTasksView(); }
});
// Swipe a to-do right to complete it.
let tvSwipe = null;
tv.el.todos.addEventListener('pointerdown', (e) => { const row = e.target.closest('[data-tv-row]'); tvSwipe = row ? { id: row.dataset.tvRow, x: e.clientX, y: e.clientY } : null; });
tv.el.todos.addEventListener('pointerup', (e) => {
  if (!tvSwipe) return;
  const dx = e.clientX - tvSwipe.x;
  const dy = e.clientY - tvSwipe.y;
  if (dx > 70 && dx > Math.abs(dy) * 1.5) { tv.swiped = true; tvToggleTodo(tvSwipe.id); }
  tvSwipe = null;
});
tv.el.tabs.addEventListener('click', (e) => { const b = e.target.closest('[data-tv-tab]'); if (b) { tv.todoTab = b.dataset.tvTab; renderTasksView(); } });

// ---- Calendar taps and swipes ----
document.getElementById('tab-tasks').addEventListener('click', (e) => {
  if (tv.swiped && e.target.closest('#tasks-cal')) { tv.swiped = false; return; }
  const open = e.target.closest('[data-tv-open]');
  if (open) { const it = tv.items.get(open.dataset.tvOpen); if (it) openTvDetail(it); return; }
  const strip = e.target.closest('[data-tv-strip]');
  if (strip) { tv.view = 'day'; tasks.selected = strip.dataset.tvStrip; tv.scrolled = ''; selectDay(strip.dataset.tvStrip); return; }
  const sday = e.target.closest('[data-tv-sday], [data-tv-mday]');
  if (sday) { const d = sday.dataset.tvSday || sday.dataset.tvMday; tv.view = 'schedule'; tvSave('tasksView', 'schedule'); tasks.selected = d; selectDay(d); return; }
  const mini = e.target.closest('[data-tv-mini]');
  if (mini) { tv.miniOpen = false; tv.scrolled = ''; selectDay(mini.dataset.tvMini); return; }
  const chip = e.target.closest('[data-tv-chip]');
  if (chip) { const d = chip.dataset.tvChip; selectDay(d.slice(0, 7) === bangkokYmd().slice(0, 7) ? bangkokYmd() : d); return; }
  if (e.target.closest('[data-tv-fab]')) { openTvFab(); return; }
  if (e.target.closest('#tv-legend-close')) { tv.legend = false; tvSave('tasksLegendHidden', '1'); renderTasksView(); }
});
let tvGridDown = null;
tv.el.cal.addEventListener('pointerdown', (e) => { tvGridDown = { x: e.clientX, y: e.clientY }; });
tv.el.cal.addEventListener('pointerup', (e) => {
  if (!tvGridDown || tv.view === 'schedule') return;
  const dx = e.clientX - tvGridDown.x;
  const dy = e.clientY - tvGridDown.y;
  tvGridDown = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { tv.swiped = true; tvShift(dx < 0 ? 1 : -1); }
});

// Each visit to the tab opens Week and Day near the current time again.
new MutationObserver(() => { if (document.getElementById('tab-tasks').hidden) tv.scrolled = ''; }).observe(document.getElementById('tab-tasks'), { attributes: true, attributeFilter: ['hidden'] });
tv.el.monthBtn.addEventListener('click', () => { if (tv.mode !== 'cal') return; tv.miniOpen = !tv.miniOpen; renderTasksView(); });
tv.el.calSw.addEventListener('click', () => tvSetMode('cal'));
tv.el.todoSw.addEventListener('click', () => tvSetMode('todos'));
tv.el.today.addEventListener('click', () => {
  tv.miniOpen = false;
  tv.scrolled = '';
  tv.monthTop = null;
  selectDay(bangkokYmd());
  if (tv.view === 'month') requestAnimationFrame(() => { tv.monthTop = tv.monthKey; tvRenderBand(); tv.el.month.querySelector('.tv-mn.is-today')?.scrollIntoView({ block: 'center' }); });
});
document.getElementById('tasks-search-button').addEventListener('click', () => document.getElementById('home-search')?.click());
