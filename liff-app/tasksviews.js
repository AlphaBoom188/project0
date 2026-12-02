// Tasks v4 views (MUEK_REDESIGN_HANDOFF.md 2.4, board MuekApp "Tasks"):
// a calendar with three views, Schedule (agenda), Week (time grid) and Month
// (grid), and the List (the day view tasks.js has always drawn: week strip,
// timeline, to-dos, notes). The header's month title opens the month picker
// (tasks.js openMonthSheet; picking a day shows Schedule at that date), the
// view button picks Schedule / Week / Month, the switch flips calendar | list.
// Saved per phone: localStorage.tasksView (schedule | week | month | list).
// Uses tasks.js's loaded window (tasks.data: reminders, occurrences, notes,
// events) and its helpers; draws nothing it can't open.
// The burger opens the drawer: "Show on calendar" (reminders, to-dos, notes,
// Google Calendar; localStorage.tasksShow, calendar views only, List keeps
// everything) and "How items look" = what a Month day shows (titles, dots or
// a count; localStorage.tasksDensity), also in the view menu on Month.

const TV_VIEWS = ['schedule', 'week', 'month'];
const tv = {
  view: (() => { try { const v = localStorage.getItem('tasksView'); return [...TV_VIEWS, 'list'].includes(v) ? v : 'schedule'; } catch { return 'schedule'; } })(),
  lastCal: 'schedule',
  show: (() => { try { return { reminder: true, todo: true, note: true, event: true, ...JSON.parse(localStorage.getItem('tasksShow') || '{}') }; } catch { return { reminder: true, todo: true, note: true, event: true }; } })(),
  density: (() => { try { const d = localStorage.getItem('tasksDensity'); return ['titles', 'dots', 'count'].includes(d) ? d : 'titles'; } catch { return 'titles'; } })(),
  legendHidden: (() => { try { return localStorage.getItem('tasksLegendHidden') === '1'; } catch { return false; } })(),
  el: {
    title: document.getElementById('tasks-month-title'),
    toolbar: document.getElementById('tasks-toolbar'),
    range: document.getElementById('tasks-range'),
    cal: document.getElementById('tasks-cal'),
    list: document.getElementById('tasks-listview'),
    schedule: document.getElementById('tasks-schedule'),
    week: document.getElementById('tasks-weekview'),
    month: document.getElementById('tasks-monthview'),
    mode: document.getElementById('tasks-mode-switch'),
  },
};
if (TV_VIEWS.includes(tv.view)) tv.lastCal = tv.view;

const HOUR_PX = 48;
const ICON_CAL = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/></svg>';
const ICON_LIST = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/></svg>';

function setTasksView(view) {
  tv.view = view;
  if (TV_VIEWS.includes(view)) tv.lastCal = view;
  try { localStorage.setItem('tasksView', view); } catch { /* private mode */ }
  renderTasksView();
}

// Items of a day for the calendar: reminder occurrences, events, and that
// day's notes (pinned notes only in List). To-dos have no time: Schedule
// lists them under today.
function tvDay(ymd) {
  const items = dayItems(ymd).map((it) => (it.kind === 'reminder'
    ? { kind: 'reminder', id: it.r.id, title: it.r.title, at: it.at, done: reminderState(it.r, it.at).done, importance: it.r.importance }
    : { kind: 'event', id: it.e.id, title: it.e.title || it.e.summary || 'Event', at: it.at, end: it.e.end, allDay: !it.at }));
  for (const n of tasks.data.notes.filter((x) => x.note_date === ymd)) items.push({ kind: 'note', id: n.id, title: n.body.split('\n')[0].slice(0, 80), at: null });
  return items.filter((it) => tv.show[it.kind] !== false);
}
const tvTodos = () => (tv.show.todo === false ? [] : tasks.data.reminders.filter((r) => !r.remind_at && r.status === 'open').map((r) => ({ kind: 'todo', id: r.id, title: r.title, importance: r.importance })));

function tvOpen(kind, id) {
  if (kind === 'reminder' || kind === 'todo') {
    const r = tasks.data.reminders.find((x) => x.id === id);
    if (r) openTaskModal(r);
  } else if (kind === 'note') {
    const n = tasks.data.notes.find((x) => x.id === id);
    if (n) openNoteModal(n);
  }
}

const tvTime = (iso) => bkkTime(iso);
const tvItemHtml = (it, { when = true } = {}) => `<button type="button" class="tv-item tv-${it.kind}${it.done ? ' is-done' : ''}${it.importance ? ` imp-${it.importance}` : ''}" data-tv-kind="${it.kind}" data-tv-id="${escapeHtml(String(it.id))}"${it.kind === 'event' ? ' disabled' : ''}>
  <span class="tv-bar" aria-hidden="true"></span>
  <span class="tv-main"><span class="tv-title">${escapeHtml(it.title)}</span>${when ? `<span class="tv-when">${it.at ? tvTime(it.at) : it.kind === 'todo' ? 'To-do' : it.kind === 'note' ? 'Note' : 'All day'}${it.kind === 'event' ? ' · Calendar' : ''}</span>` : ''}</span>
</button>`;

// ---- Schedule: an agenda from the chosen day to the end of the loaded window ----
function renderSchedule() {
  const today = bangkokYmd();
  const from = tasks.selected || today;
  const end = tasks.data.end;
  const out = [];
  let lastMonth = '';
  for (let ymd = from; ymd < end; ymd = addDays(ymd, 1)) {
    const items = tvDay(ymd);
    if (ymd === today) items.push(...tvTodos());
    if (!items.length && ymd !== today && ymd !== from) continue;
    const month = ymd.slice(0, 7);
    if (month !== lastMonth) {
      const [y, m] = ymdParts(ymd);
      out.push(`<p class="tv-month-banner">${MONTHS_LONG[m - 1]} ${y}</p>`);
      lastMonth = month;
    }
    out.push(`<section class="tv-day${ymd === today ? ' is-today' : ''}" data-ymd="${ymd}"><div class="tv-date"><span class="tv-wd">${WEEKDAY_SHORT[weekdayOf(ymd)]}</span><span class="tv-n">${Number(ymd.slice(8))}</span></div>
      <div class="tv-items">${items.length ? items.map((it) => tvItemHtml(it)).join('') : '<p class="tv-empty">Nothing planned</p>'}</div></section>`);
  }
  tv.el.schedule.innerHTML = out.join('') || '<p class="empty-state">Nothing planned. Tap + to add a reminder, or forward any message to Muek in LINE and it finds the to-dos.</p>';
  tv.el.range.textContent = `From ${longDate(from)}`;
}

// ---- Week: 7 columns, an all-day row, an hour grid opening near now ----
function renderWeek() {
  const start = mondayOf(tasks.selected || bangkokYmd());
  const today = bangkokYmd();
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const heads = days.map((d) => `<button type="button" class="tv-col-head${d === today ? ' is-today' : ''}" data-tv-day="${d}"><span>${WEEKDAY_SHORT[weekdayOf(d)].slice(0, 2)}</span><b>${Number(d.slice(8))}</b></button>`).join('');
  const allDay = days.map((d) => {
    const items = tvDay(d).filter((it) => !it.at);
    if (d === today) items.push(...tvTodos());
    return `<div class="tv-allday-cell">${items.slice(0, 2).map((it) => `<button type="button" class="tv-chip tv-${it.kind}" data-tv-kind="${it.kind}" data-tv-id="${escapeHtml(String(it.id))}"${it.kind === 'event' ? ' disabled' : ''}>${escapeHtml(it.title)}</button>`).join('')}${items.length > 2 ? `<span class="tv-more">+${items.length - 2}</span>` : ''}</div>`;
  }).join('');
  const hours = Array.from({ length: 24 }, (_, h) => `<span class="tv-hour" style="top:${h * HOUR_PX}px">${String(h).padStart(2, '0')}:00</span>`).join('');
  const cols = days.map((d) => {
    const blocks = tvDay(d).filter((it) => it.at).map((it) => {
      const [hh, mm] = tvTime(it.at).split(':').map(Number);
      const top = (hh + mm / 60) * HOUR_PX;
      let h = HOUR_PX / 2;
      if (it.kind === 'event' && it.end) h = Math.max(HOUR_PX / 2, ((new Date(it.end) - new Date(it.at)) / 3600000) * HOUR_PX);
      return `<button type="button" class="tv-block tv-${it.kind}${it.done ? ' is-done' : ''}" style="top:${top}px;height:${Math.min(h, 24 * HOUR_PX - top)}px" data-tv-kind="${it.kind}" data-tv-id="${escapeHtml(String(it.id))}"${it.kind === 'event' ? ' disabled' : ''}><span>${escapeHtml(it.title)}</span><small>${tvTime(it.at)}</small></button>`;
    }).join('');
    let now = '';
    if (d === today) {
      const [hh, mm] = bkkTime(new Date().toISOString()).split(':').map(Number);
      now = `<span class="tv-now" style="top:${(hh + mm / 60) * HOUR_PX}px" aria-hidden="true"></span>`;
    }
    return `<div class="tv-col${d === today ? ' is-today' : ''}">${blocks}${now}</div>`;
  }).join('');
  const legend = tv.legendHidden ? '' : `<div class="tv-legend"><span><i class="tv-swatch tv-reminder"></i>Reminder</span><span><i class="tv-swatch tv-todo"></i>To-do</span><span><i class="tv-swatch tv-event"></i>Calendar</span><button type="button" class="icon-button" id="tv-legend-close" aria-label="Hide the legend">${lucide('x', 16)}</button></div>`;
  tv.el.week.innerHTML = `${legend}<div class="tv-week-head"><span></span>${heads}</div><div class="tv-week-allday"><span class="tv-allday-label">All day</span>${allDay}</div>
    <div class="tv-week-scroll" id="tv-week-scroll"><div class="tv-week-grid" style="height:${24 * HOUR_PX}px"><div class="tv-hours">${hours}</div>${cols}</div></div>`;
  const [s0, e0] = [days[0], days[6]];
  tv.el.range.textContent = `${Number(s0.slice(8))} ${MONTHS_LONG[ymdParts(s0)[1] - 1].slice(0, 3)} – ${Number(e0.slice(8))} ${MONTHS_LONG[ymdParts(e0)[1] - 1].slice(0, 3)}`;
  const scroll = document.getElementById('tv-week-scroll');
  const nowH = Number(bkkTime(new Date().toISOString()).slice(0, 2));
  scroll.scrollTop = Math.max(0, (nowH - 1) * HOUR_PX);
  document.getElementById('tv-legend-close')?.addEventListener('click', () => {
    tv.legendHidden = true;
    try { localStorage.setItem('tasksLegendHidden', '1'); } catch { /* private mode */ }
    renderWeek();
  });
}

// ---- Month: a 6 x 7 grid, two titles a day then "+n"; tap a day -> Schedule there ----
function renderMonthView() {
  const sel = tasks.selected || bangkokYmd();
  const first = `${sel.slice(0, 8)}01`;
  const start = mondayOf(first);
  const today = bangkokYmd();
  const heads = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<span class="tv-mhead">${d}</span>`).join('');
  const cells = Array.from({ length: 42 }, (_, i) => {
    const ymd = addDays(start, i);
    const items = tvDay(ymd);
    const cls = ['tv-mcell', ymd.slice(0, 7) !== sel.slice(0, 7) ? 'is-outside' : '', ymd === today ? 'is-today' : ''].join(' ');
    let body = '';
    if (!items.length) body = '';
    else if (tv.density === 'dots') body = `<span class="tv-mdots">${items.slice(0, 6).map((it) => `<i class="tv-mdot tv-${it.kind}"></i>`).join('')}</span>`;
    else if (tv.density === 'count') body = `<span class="tv-mcount">${items.length}</span>`;
    else body = `${items.slice(0, 2).map((it) => `<span class="tv-mchip tv-${it.kind}">${escapeHtml(it.title)}</span>`).join('')}${items.length > 2 ? `<span class="tv-more">+${items.length - 2}</span>` : ''}`;
    return `<button type="button" class="${cls}" data-tv-day="${ymd}" aria-label="${longDate(ymd)}${items.length ? `, ${items.length} item${items.length === 1 ? '' : 's'}` : ''}"><span class="tv-mn">${Number(ymd.slice(8))}</span>${body}</button>`;
  }).join('');
  tv.el.month.innerHTML = `<div class="tv-mgrid tv-density-${tv.density}">${heads}${cells}</div>`;
  const [y, m] = ymdParts(sel);
  tv.el.range.textContent = `${MONTHS_LONG[m - 1]} ${y}`;
}

function renderTasksView() {
  if (!tasks.data) return;
  const sel = tasks.selected || bangkokYmd();
  const [y, m] = ymdParts(sel);
  tv.el.title.textContent = `${MONTHS_LONG[m - 1]}${y !== ymdParts(bangkokYmd())[0] ? ` ${y}` : ''}`;
  const list = tv.view === 'list';
  tv.el.list.hidden = !list;
  tv.el.cal.hidden = list;
  tv.el.toolbar.hidden = list;
  tv.el.schedule.hidden = tv.view !== 'schedule';
  tv.el.week.hidden = tv.view !== 'week';
  tv.el.month.hidden = tv.view !== 'month';
  tv.el.mode.innerHTML = list ? ICON_CAL : ICON_LIST;
  tv.el.mode.setAttribute('aria-label', list ? 'Show the calendar' : 'Show the list');
  if (tv.view === 'schedule') renderSchedule();
  else if (tv.view === 'week') renderWeek();
  else if (tv.view === 'month') renderMonthView();
}

// tasks.js draws the List; every redraw also redraws the active view.
const baseRenderTasks = renderTasks;
// eslint-disable-next-line no-func-assign
renderTasks = function renderTasksWithViews(...args) {
  const out = baseRenderTasks(...args);
  renderTasksView();
  return out;
};

// Moving through time: Schedule by a week, Week by a week, Month by a month.
function tvShift(dir) {
  const sel = tasks.selected || bangkokYmd();
  let next;
  if (tv.view === 'month') {
    const [y, m] = ymdParts(sel);
    next = new Date(Date.UTC(y, m - 1 + dir, 1)).toISOString().slice(0, 10);
  } else next = addDays(sel, 7 * dir);
  selectDay(next);
}

document.getElementById('tasks-prev').addEventListener('click', () => tvShift(-1));
document.getElementById('tasks-next').addEventListener('click', () => tvShift(1));
document.getElementById('tasks-today').addEventListener('click', () => selectDay(bangkokYmd()));
tv.el.mode.addEventListener('click', () => setTasksView(tv.view === 'list' ? tv.lastCal : 'list'));
document.getElementById('tasks-search-button').addEventListener('click', () => document.getElementById('home-search')?.click());
const DENSITIES = [
  { id: 'titles', icon: 'list', title: 'Titles', hint: 'Up to 2 titles a day, then +n' },
  { id: 'dots', icon: 'circle-dot', title: 'Dots', hint: 'A dot for each item, coloured by kind' },
  { id: 'count', icon: 'hash', title: 'Count', hint: 'How many items each day has' },
];
const densityLabel = () => DENSITIES.find((d) => d.id === tv.density).title;
function setDensity(id) {
  tv.density = id;
  try { localStorage.setItem('tasksDensity', id); } catch { /* private mode */ }
  renderTasksView();
  renderDrawer();
}
function openDensitySheet() {
  openActionSheet({ title: 'Each day shows', actions: DENSITIES.map((d) => ({ icon: d.icon, title: d.title, hint: d.hint, checked: d.id === tv.density, run: () => setDensity(d.id) })) });
}
document.getElementById('tasks-view-button').addEventListener('click', () => {
  const views = [
    { id: 'schedule', icon: 'list', title: 'Schedule', hint: 'Everything coming up, day by day' },
    { id: 'week', icon: 'layers', title: 'Week', hint: 'Seven days on a time grid' },
    { id: 'month', icon: 'target', title: 'Month', hint: 'The whole month at a glance' },
  ];
  const actions = views.map((v) => ({ icon: v.icon, title: v.title, hint: v.hint, checked: tv.view === v.id, run: () => setTasksView(v.id) }));
  if (tv.view === 'month') actions.push({ icon: 'sliders', title: `Each day shows: ${densityLabel()}`, hint: 'Titles, dots or a count', run: openDensitySheet });
  openActionSheet({ title: 'View', actions });
});

// ---- The burger drawer ----
const drawer = document.getElementById('tasks-drawer');
const SHOW_KINDS = [
  { kind: 'reminder', label: 'Reminders', sub: 'Timed reminders and bills to pay' },
  { kind: 'todo', label: 'To-dos', sub: 'Things to do with no time, under today' },
  { kind: 'note', label: 'Notes', sub: 'Notes saved on a day' },
  { kind: 'event', label: 'Google Calendar', sub: 'Events from your calendar, read only' },
];
function renderDrawer() {
  document.getElementById('tasks-drawer-filters').innerHTML = SHOW_KINDS.map((k) => `<label class="toggle-row"><span>${k.label}<span class="toggle-sub">${k.sub}</span></span><input type="checkbox" role="switch" data-tv-show="${k.kind}"${tv.show[k.kind] !== false ? ' checked' : ''} /></label>`).join('');
  document.getElementById('tasks-drawer-look-meta').textContent = `Month days show: ${densityLabel()}`;
}
function openDrawer() { renderDrawer(); drawer.hidden = false; drawer.querySelector('.drawer-panel [data-drawer-close]').focus(); }
function closeDrawer() { drawer.hidden = true; document.getElementById('tasks-menu-button').focus(); }
document.getElementById('tasks-menu-button').addEventListener('click', openDrawer);
drawer.addEventListener('click', (e) => { if (e.target.closest('[data-drawer-close]')) closeDrawer(); });
drawer.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
drawer.addEventListener('change', (e) => {
  const kind = e.target.dataset.tvShow;
  if (!kind) return;
  tv.show[kind] = e.target.checked;
  try { localStorage.setItem('tasksShow', JSON.stringify(tv.show)); } catch { /* private mode */ }
  if (tv.view === 'list') setTasksView(tv.lastCal); // the filter is for the calendar: show it
  else renderTasksView();
});
document.getElementById('tasks-drawer-look').addEventListener('click', () => { drawer.hidden = true; openDensitySheet(); });
document.getElementById('tasks-drawer-settings').addEventListener('click', () => { drawer.hidden = true; switchTab('settings'); });

// Taps on items open them; a day in Month (or a Week column head) opens Schedule there.
tv.el.cal.addEventListener('click', (e) => {
  const item = e.target.closest('[data-tv-kind]');
  if (item && !item.disabled) { tvOpen(item.dataset.tvKind, item.dataset.tvId); return; }
  const day = e.target.closest('[data-tv-day]');
  if (day) { tasks.selected = day.dataset.tvDay; setTasksView('schedule'); selectDay(day.dataset.tvDay); }
});
