// Redesigned Home (MUEK_REDESIGN_HANDOFF.md 2.3): header date, the 4 round
// actions, Get set up (5 steps, hideable), Today (reminders and to-dos with a
// tick and Undo), the Monthly report row, the quick-add dock and its sheet,
// Search everything and Alerts. Loaded after actions.js; shares app.js globals.

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function homeDateLine(d = new Date()) {
  const b = new Date(d.getTime() + 7 * 3600000);
  return `${WD[b.getUTCDay()]} ${b.getUTCDate()} ${MO[b.getUTCMonth()]}`;
}
// Header date (board): "Sunday 29 November".
const WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MO_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function homeHeaderDate(d = new Date()) {
  const b = new Date(d.getTime() + 7 * 3600000);
  return `${WD_LONG[b.getUTCDay()]} ${b.getUTCDate()} ${MO_LONG[b.getUTCMonth()]}`;
}
document.getElementById('home-date').textContent = homeHeaderDate();

// ---- Round actions ----
// Board HomeC: Expense and Income open Quick add on that kind (the full form stays on + and History).
document.getElementById('home-expense').addEventListener('click', () => openQuickAdd('expense'));
document.getElementById('home-income').addEventListener('click', () => openQuickAdd('income'));
document.getElementById('home-hero').addEventListener('click', () => switchTab('budgets'));
document.getElementById('home-report-row').addEventListener('click', () => openReport(-1));
document.getElementById('home-today-all').addEventListener('click', () => switchTab('tasks'));

// ---- Get set up: 5 steps in the first week, hideable ----
const setupHiddenKey = 'setupHidden';
function setupHidden() { try { return localStorage.getItem(setupHiddenKey) === '1'; } catch { return false; } }
let setupOpen = false;
async function renderSetup(seq, txns, firstWeek) {
  const card = document.getElementById('home-setup');
  if (!firstWeek || setupHidden()) { card.hidden = true; return; }
  const [report, accounts, rem] = await Promise.all([
    homeCycleReport,
    cachedGet(`/accounts/${lineUserId}`).then((r) => r.accounts || []).catch(() => []),
    cachedGet(`/reminders/${lineUserId}?from=${encodeURIComponent(new Date(Date.now() - 86400000).toISOString())}&to=${encodeURIComponent(new Date(Date.now() + 30 * 86400000).toISOString())}`).then((r) => r.reminders || []).catch(() => []),
  ]);
  if (seq !== homeLoadSeq) return;
  let cycleSet = false;
  try { cycleSet = localStorage.getItem('cycleConfirmed') === '1'; } catch { /* private mode */ }
  cycleSet = cycleSet || Boolean(currentUser && currentUser.billing_cycle_start_day && currentUser.billing_cycle_start_day !== 1);
  const steps = [
    { key: 'line', title: 'Sign in with LINE', meta: 'Done', done: true, go: () => {} },
    { key: 'accounts', title: 'Add your accounts', meta: accounts.length ? `${accounts.length} account${accounts.length === 1 ? '' : 's'}` : 'Bank, card, e-wallet or cash', done: accounts.length > 0, go: () => switchTab('networth') },
    { key: 'cycle', title: 'Set your billing cycle', meta: cycleSet ? `Starts on day ${(currentUser && currentUser.billing_cycle_start_day) || 1}` : 'The day your month starts', done: cycleSet, go: () => { switchTab('settings'); try { localStorage.setItem('cycleConfirmed', '1'); } catch { /* private mode */ } setTimeout(() => document.getElementById('setting-cycle-day')?.focus(), 300); } },
    { key: 'budget', title: 'Set monthly budgets', meta: 'A limit for each category', done: Boolean(report && report.categories.some((r) => r.budget)), go: () => switchTab('budgets') },
    { key: 'reminders', title: 'Turn on LINE reminders', meta: 'Bills, budgets and to-dos', done: rem.length > 0, go: () => { switchTab('tasks'); if (typeof openTaskModal === 'function') openTaskModal(null); } },
  ];
  const doneCount = steps.filter((x) => x.done).length;
  if (doneCount === steps.length) { card.hidden = true; return; }
  card.hidden = false;
  document.getElementById('home-setup-count').textContent = `${doneCount} of ${steps.length}`;
  document.getElementById('home-setup-bar').style.width = `${(doneCount / steps.length) * 100}%`;
  const next = steps.find((x) => !x.done);
  const nextBox = document.getElementById('home-setup-next');
  nextBox.innerHTML = `<span class="row-main"><span class="row-title">Next: ${escapeHtml(next.title)}</span><span class="row-meta">${escapeHtml(next.meta)}</span></span><button type="button" class="btn btn-sm setup-start">Start</button>`;
  nextBox.querySelector('.setup-start').addEventListener('click', next.go);
  const list = document.getElementById('home-setup-list');
  list.innerHTML = steps.map((x) => `<li><button type="button" class="row setup-row${x.done ? ' is-done' : ''}" data-step="${x.key}"${x.done ? ' disabled' : ''}>
    <span class="setup-check" aria-hidden="true">${x.done ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : ''}</span>
    <span class="row-main"><span class="row-title">${escapeHtml(x.title)}</span><span class="row-meta">${escapeHtml(x.meta)}</span></span>
  </button></li>`).join('');
  list.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => steps.find((x) => x.key === b.dataset.step).go()));
  list.hidden = !setupOpen;
  nextBox.hidden = setupOpen;
}
document.getElementById('home-setup-toggle').addEventListener('click', (e) => {
  setupOpen = !setupOpen;
  e.currentTarget.setAttribute('aria-expanded', String(setupOpen));
  e.currentTarget.textContent = setupOpen ? 'Show less' : 'See all steps';
  document.getElementById('home-setup-list').hidden = !setupOpen;
  document.getElementById('home-setup-next').hidden = setupOpen;
});
document.getElementById('home-setup-hide').addEventListener('click', () => {
  try { localStorage.setItem(setupHiddenKey, '1'); } catch { /* private mode */ }
  document.getElementById('home-setup').hidden = true;
  showToast({ title: 'Set up hidden', description: 'Find these steps in Account any time.' });
});

// ---- Today: overdue and today's reminders, and to-dos ----
let todaySeq = 0;
async function renderHomeToday() {
  const seq = ++todaySeq;
  const wrap = document.getElementById('home-today');
  const ymd = bangkokYmd();
  const dayStart = new Date(`${ymd}T00:00:00+07:00`);
  const dayEnd = new Date(dayStart.getTime() + 86400000);
  let data;
  try {
    data = await cachedGet(`/reminders/${lineUserId}?from=${encodeURIComponent(dayStart.toISOString())}&to=${encodeURIComponent(dayEnd.toISOString())}`);
  } catch { wrap.hidden = true; return; }
  if (seq !== todaySeq) return;
  const open = (data.reminders || []).filter((r) => r.status === 'open' && (!r.kind || r.kind === 'reminder' || r.kind === 'todo'));
  const due = open.filter((r) => !r.remind_at || new Date(r.remind_at) < dayEnd)
    .sort((a, b) => (a.remind_at ? new Date(a.remind_at) : dayEnd) - (b.remind_at ? new Date(b.remind_at) : dayEnd));
  const items = due.slice(0, 5);
  wrap.hidden = items.length === 0;
  // Board: "3 open · 2 overdue" under the heading; rows "Overdue · Sat 28, 15:00 · Urgent"
  // (Ember text) or "Today 08:00 · Every weekday".
  const late = due.filter((r) => r.remind_at && new Date(r.remind_at) < dayStart).length;
  document.getElementById('home-today-note').textContent = `${due.length} open${late ? ` · ${late} overdue` : ''}`;
  const hhmm = (iso) => new Date(new Date(iso).getTime() + 7 * 3600000).toISOString().slice(11, 16);
  const IMP = ['', 'Important', 'Urgent'];
  const RPT = { daily: 'Every day', weekdays: 'Every weekday', weekly: 'Every week', monthly: 'Every month' };
  const list = document.getElementById('home-today-list');
  list.innerHTML = items.map((r) => {
    const overdue = r.remind_at && new Date(r.remind_at) < dayStart;
    const day = (iso) => { const x = new Date(new Date(iso).getTime() + 7 * 3600000); return `${WD[x.getUTCDay()]} ${x.getUTCDate()}`; };
    const parts = [!r.remind_at ? 'To-do' : overdue ? `Overdue · ${day(r.remind_at)}, ${hhmm(r.remind_at)}` : `Today ${hhmm(r.remind_at)}`];
    if (r.repeat && r.repeat !== 'none' && RPT[r.repeat]) parts.push(RPT[r.repeat]);
    if (IMP[r.importance]) parts.push(IMP[r.importance]);
    return `<li class="row today-row"><button type="button" class="today-tick" data-today-done="${r.id}" role="checkbox" aria-checked="false" aria-label="Done: ${escapeHtml(r.title)}"><span aria-hidden="true"></span></button>
      <button type="button" class="today-body" data-today-open><span class="row-title">${escapeHtml(r.title)}</span><span class="row-meta${overdue ? ' is-late' : ''}">${escapeHtml(parts.join(' · '))}</span></button></li>`;
  }).join('');
  list.querySelectorAll('[data-today-open]').forEach((b) => b.addEventListener('click', () => switchTab('tasks')));
  list.querySelectorAll('[data-today-done]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.dataset.todayDone;
    const row = b.closest('li');
    const title = row.querySelector('.row-title').textContent;
    b.disabled = true;
    try {
      await apiRequest(`/reminders/${lineUserId}/${id}/done`, { method: 'POST' });
      row.classList.add('is-done');
      b.setAttribute('aria-checked', 'true');
      showToast({ title: 'Done', description: title, undo: async () => { await apiRequest(`/reminders/${lineUserId}/${id}/reopen`, { method: 'POST' }); renderHomeToday(); } });
      setTimeout(() => renderHomeToday(), 600);
    } catch (error) {
      b.disabled = false;
      showError(plainError(error));
    }
  }));
}

// ---- Alerts: what needs you (badge count) ----
async function collectAlerts() {
  const out = [];
  const report = await homeCycleReport.catch(() => null);
  for (const r of (report && report.categories) || []) {
    if (r.budget && r.spent > r.budget) out.push({ title: `${r.name} is over budget`, meta: `${formatBaht(r.spent)} of ${formatBaht(r.budget)}`, go: () => switchTab('budgets'), bad: true });
    else if (r.budget && r.pct >= 90) {
      const end = new Date(new Date(report.end).getTime() - 86400000 + 7 * 3600000);
      out.push({ title: `${r.name} is at ${r.pct}%`, meta: `${formatBaht(r.budget - r.spent)} left until ${end.getUTCDate()} ${MO[end.getUTCMonth()]}`, go: () => switchTab('budgets') });
    }
  }
  const [rem, groups, subs] = await Promise.all([
    cachedGet(`/reminders/${lineUserId}?from=${encodeURIComponent(new Date(Date.now() - 7 * 86400000).toISOString())}&to=${encodeURIComponent(new Date().toISOString())}`).catch(() => null),
    cachedGet(`/groups/${lineUserId}`).catch(() => null),
    cachedGet(`/recurring/${lineUserId}/overview`).catch(() => null),
  ]);
  const overdue = ((rem && rem.reminders) || []).filter((r) => r.status === 'open' && r.remind_at && new Date(r.remind_at) < new Date(`${bangkokYmd()}T00:00:00+07:00`));
  if (overdue.length) out.push({ title: `${overdue.length} overdue reminder${overdue.length === 1 ? '' : 's'}`, meta: overdue.slice(0, 2).map((r) => r.title).join(', '), go: () => switchTab('tasks') });
  const owe = ((groups && groups.groups) || []).reduce((s, g) => s + Number(g.i_owe || g.you_owe || 0), 0);
  if (owe > 0) out.push({ title: `You owe ${formatBaht(owe)} in LINE groups`, meta: 'Pay from the group page', go: () => switchTab('groups') });
  const ov = subs && (subs.overview || subs);
  const dueToday = ((ov && ov.items) || []).filter((i) => i.status === 'overdue' || i.days_until === 0);
  if (dueToday.length) out.push({ title: `${dueToday.length} bill${dueToday.length === 1 ? '' : 's'} due`, meta: dueToday.slice(0, 2).map((i) => i.description || i.name).filter(Boolean).join(', '), go: () => switchTab('budgets') });
  return out;
}
let alertsCache = [];
async function renderAlertBadge() {
  alertsCache = await collectAlerts().catch(() => []);
  const badge = document.getElementById('home-alerts-count');
  badge.textContent = String(alertsCache.length);
  badge.hidden = alertsCache.length === 0;
  document.getElementById('home-alerts').setAttribute('aria-label', alertsCache.length ? `Alerts, ${alertsCache.length}` : 'Alerts');
}
document.getElementById('home-alerts').addEventListener('click', async () => {
  const modal = document.getElementById('alerts-modal');
  modal.hidden = false;
  const list = document.getElementById('alerts-list');
  list.innerHTML = '<li class="row"><span class="skeleton skeleton-line"></span></li>';
  alertsCache = await collectAlerts().catch(() => []);
  document.getElementById('alerts-empty').hidden = alertsCache.length > 0;
  list.hidden = alertsCache.length === 0;
  const bell = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/></svg>';
  list.innerHTML = alertsCache.map((a, i) => `<li><button type="button" class="row alert-row" data-alert="${i}"><span class="cat-tile" aria-hidden="true">${bell}</span><span class="row-main"><span class="row-title">${escapeHtml(a.title)}</span><span class="row-meta">${escapeHtml(a.meta || '')}</span></span><span class="row-chev" aria-hidden="true">${lucide('chevron-right')}</span></button></li>`).join('');
  list.querySelectorAll('[data-alert]').forEach((b) => b.addEventListener('click', () => { modal.hidden = true; alertsCache[Number(b.dataset.alert)].go(); }));
});
document.getElementById('alerts-close').addEventListener('click', () => { document.getElementById('alerts-modal').hidden = true; });

// ---- Search everything ----
let searchSeq = 0;
let searchTimer = null;
const searchInput = document.getElementById('search-everything');
// Recent searches (board): the last 4 queries that found something, on this phone.
function recentSearches() { try { return JSON.parse(localStorage.getItem('recentSearches') || '[]').slice(0, 4); } catch { return []; } }
function rememberSearch(q) {
  try { localStorage.setItem('recentSearches', JSON.stringify([q, ...recentSearches().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 4))); } catch { /* private mode */ }
}
function renderRecentSearches() {
  const list = recentSearches();
  const wrap = document.getElementById('search-recent-wrap');
  wrap.hidden = list.length === 0 || searchInput.value.trim().length >= 2;
  document.getElementById('search-recent').innerHTML = list.map((x) => `<button type="button" class="chip" data-recent-search="${escapeHtml(x)}">${escapeHtml(x)}</button>`).join('');
}
document.getElementById('search-recent').addEventListener('click', (e) => {
  const b = e.target.closest('[data-recent-search]');
  if (!b) return;
  searchInput.value = b.dataset.recentSearch;
  renderRecentSearches();
  runSearch();
});
document.getElementById('home-search').addEventListener('click', () => {
  document.getElementById('search-modal').hidden = false;
  document.getElementById('search-results').innerHTML = '';
  document.getElementById('search-count').hidden = true;
  document.getElementById('search-status').hidden = true;
  searchInput.value = '';
  renderRecentSearches();
  setTimeout(() => searchInput.focus(), 50);
});
document.getElementById('search-close').addEventListener('click', () => { document.getElementById('search-modal').hidden = true; });
searchInput.addEventListener('input', () => {
  renderRecentSearches();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 250);
});
async function runSearch() {
  const q = searchInput.value.trim();
  const seq = ++searchSeq;
  const status = document.getElementById('search-status');
  const box = document.getElementById('search-results');
  const count = document.getElementById('search-count');
  if (q.length < 2) { box.innerHTML = ''; status.hidden = true; count.hidden = true; return; }
  setAiStatus(status, 'working', 'Searching…');
  try {
    const { groups } = await apiRequest(`/search/${lineUserId}?q=${encodeURIComponent(q)}`);
    if (seq !== searchSeq) return;
    status.hidden = true;
    const n = groups.reduce((sum, g) => sum + g.items.length, 0);
    count.textContent = `${n} result${n === 1 ? '' : 's'}`;
    count.hidden = n === 0;
    if (n) rememberSearch(q);
    box.innerHTML = n ? '' : '<p class="search-none">Nothing matches. Try a shop, a category or an amount.</p>';
    box.innerHTML += groups.map((g) => `<section class="search-group"><h3 class="sheet-section">${escapeHtml(g.title)} · ${g.items.length}</h3>
      <ul class="card card-flush sheet-card row-list">${g.items.map((it) => `<li><button type="button" class="row" data-search-tab="${g.tab}" data-search-id="${escapeHtml(it.id)}" data-search-kind="${g.key}">
        <span class="row-main"><span class="row-title">${escapeHtml(it.title || '')}</span><span class="row-meta">${escapeHtml(it.meta || '')}</span></span>
        ${it.amount !== undefined ? `<span class="row-end"><span class="row-value${it.type === 'income' ? ' amount-income' : ''}">${it.type === 'income' ? formatBaht(it.amount, { sign: true }) : formatBaht(it.amount)}</span></span>` : ''}
      </button></li>`).join('')}</ul></section>`).join('');
    box.querySelectorAll('[data-search-tab]').forEach((b) => b.addEventListener('click', async () => {
      document.getElementById('search-modal').hidden = true;
      switchTab(b.dataset.searchTab);
      if (b.dataset.searchKind === 'entries') {
        const r = await apiRequest(`/transactions/${lineUserId}/${b.dataset.searchId}`).catch(() => null);
        if (r && r.transaction) openEntrySheet(r.transaction);
      }
    }));
  } catch (error) {
    if (seq !== searchSeq) return;
    setAiStatus(status, 'error', plainError(error));
  }
}

// ---- Quick add: "Try coffee 60" dock and its sheet ----
const qa = {
  modal: document.getElementById('quick-add-modal'),
  input: document.getElementById('quick-add-text'),
  status: document.getElementById('quick-add-status'),
  trace: document.getElementById('quick-add-trace'),
  rows: document.getElementById('quick-add-rows'),
  save: document.getElementById('quick-add-save'),
  type: 'expense',
  parsed: null,
  seq: 0,
  timer: null,
};
const QA_EXAMPLES = { expense: ['coffee 60', 'grab 142 yesterday', 'remind me pay rent 5 Dec 9am'], income: ['Ann 500', 'refund 1200', 'sold a shirt 350'] };
const QA_PLACEHOLDER = { expense: 'coffee 60, or remind me …', income: 'Ann 500, refund 1200…' };
const qaSaveLabel = () => (qa.parsed && qa.parsed.kind === 'reminder' ? 'Add reminder' : qa.type === 'income' ? 'Save income' : 'Save expense');
const QA_YESTERDAY = /\s*\b(yesterday)\b\s*|\s*เมื่อวาน\s*/i;
function setQaType(type) {
  qa.type = type;
  for (const b of document.querySelectorAll('[data-qa-type]')) b.setAttribute('aria-selected', String(b.dataset.qaType === type));
  document.getElementById('quick-add-examples').innerHTML = QA_EXAMPLES[type].map((x) => `<button type="button" class="chip" data-qa-example="${escapeHtml(x)}">${escapeHtml(x)}</button>`).join('');
  qa.input.placeholder = QA_PLACEHOLDER[type];
  qa.save.textContent = qaSaveLabel();
  if (qa.input.value.trim()) readQuickAdd();
}
function syncQaParts() {
  const empty = !qa.input.value.trim();
  document.getElementById('quick-add-try').hidden = !empty;
  document.getElementById('quick-add-examples').hidden = !empty;
  document.getElementById('quick-add-trace-label').hidden = qa.trace.hidden;
  qa.save.textContent = qaSaveLabel();
}
function openQuickAdd(type = 'expense') {
  qa.modal.hidden = false;
  qa.input.value = '';
  qa.parsed = null;
  qa.save.disabled = true;
  qa.trace.hidden = true;
  qa.status.hidden = true;
  setQaType(type === 'income' ? 'income' : 'expense');
  syncQaParts();
  setTimeout(() => qa.input.focus(), 50);
}
document.getElementById('quick-add-open').addEventListener('click', () => openQuickAdd('expense'));
// "More details": the full Add form (account, date, category, photo), carrying what was typed.
document.getElementById('quick-add-more').addEventListener('click', async () => {
  const p = qa.parsed && qa.parsed.kind === 'entry' ? qa.parsed : null;
  const typed = qa.input.value.trim();
  qa.modal.hidden = true;
  await openAddExpenseModal(qa.type === 'income' ? 'income' : 'expense');
  if (p && p.amount) el.fieldAmount.value = p.amount;
  el.fieldDescription.value = p ? (p.description || '') : typed;
  if (p && p.category_id && [...el.fieldCategory.options].some((o) => o.value === p.category_id)) { el.fieldCategory.value = p.category_id; renderEntryCategoryChips(); }
  if (p && p.yesterday) { const d = new Date(Date.now() - 86400000); el.fieldDate.value = bangkokYmd(d); }
});
document.getElementById('quick-add-mic').addEventListener('click', () => { qa.modal.hidden = true; openListeningSheet({ start: true }); });
document.getElementById('quick-add-cancel').addEventListener('click', () => { qa.modal.hidden = true; });
for (const b of document.querySelectorAll('[data-qa-type]')) b.addEventListener('click', () => setQaType(b.dataset.qaType));
document.getElementById('quick-add-examples').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-qa-example]');
  if (!chip) return;
  qa.input.value = chip.dataset.qaExample;
  readQuickAdd();
});
qa.input.addEventListener('input', () => { syncQaParts(); clearTimeout(qa.timer); qa.timer = setTimeout(readQuickAdd, 400); });
qa.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !qa.save.disabled) { e.preventDefault(); qa.save.click(); } });

async function readQuickAdd() {
  const raw = qa.input.value.trim();
  const yesterday = QA_YESTERDAY.test(raw) && !/^(remind|เตือน|อย่าลืม)/i.test(raw);
  const text = yesterday ? raw.replace(QA_YESTERDAY, ' ').trim() : raw;
  const seq = ++qa.seq;
  qa.parsed = null;
  qa.save.disabled = true;
  syncQaParts();
  if (!text) { qa.trace.hidden = true; qa.status.hidden = true; syncQaParts(); return; }
  setAiStatus(qa.status, 'working', 'Reading…');
  try {
    const r = await apiRequest(`/voice/${lineUserId}/parse-text`, { method: 'POST', body: JSON.stringify({ text, type: qa.type === 'income' ? 'income' : undefined }) });
    if (seq !== qa.seq) return;
    if (r.kind === 'reminder') {
      qa.parsed = { kind: 'reminder', text };
      setAiStatus(qa.status, 'done', 'This looks like a reminder. It opens in Tasks to set the time.');
      qa.trace.hidden = true;
      qa.save.disabled = false;
      syncQaParts();
      return;
    }
    if (r.kind !== 'entry') {
      setAiStatus(qa.status, 'error', 'Add an amount, like “taxi 120”, or start with “remind me”.');
      qa.trace.hidden = true;
      syncQaParts();
      return;
    }
    const e = r.entry;
    qa.parsed = { kind: 'entry', ...e, type: qa.type === 'income' ? 'income' : e.type, yesterday };
    qa.status.hidden = true;
    const accountName = document.querySelector('#field-account option:checked')?.textContent;
    const rowsHtml = [
      ['Type', qa.parsed.type === 'income' ? 'Income' : 'Expense'],
      ['Amount', qa.parsed.type === 'income' ? formatBaht(e.amount, { sign: true }) : formatBaht(e.amount)],
      ['Category', e.category_name || 'Auto'],
      ['Date', yesterday ? 'Yesterday' : 'Today'],
      ['Account', accountName && accountName !== 'No account' ? accountName : 'No account'],
    ].map(([k, v]) => `<li class="row qa-row"><span class="row-main"><span class="row-meta">${k}</span></span><span class="row-end"><span class="row-value">${escapeHtml(v)}</span></span></li>`).join('');
    qa.rows.innerHTML = rowsHtml;
    qa.trace.hidden = false;
    qa.save.disabled = false;
    syncQaParts();
  } catch (error) {
    if (seq !== qa.seq) return;
    setAiStatus(qa.status, 'error', plainError(error));
  }
}

qa.save.addEventListener('click', async () => {
  const p = qa.parsed;
  if (!p) return;
  if (p.kind === 'reminder') {
    qa.modal.hidden = true;
    switchTab('tasks');
    if (typeof openTaskModal === 'function') {
      openTaskModal(null);
      setTimeout(() => { const t = document.getElementById('task-title'); if (t) t.value = p.text.replace(/^(remind( me)?( to)?|เตือน|อย่าลืม)\s*/i, ''); }, 50);
    }
    return;
  }
  qa.save.disabled = true;
  try {
    let categoryId = p.category_id || undefined;
    if (p.type === 'income' && !categoryId) {
      const { categories } = await cachedGet(`/categories/${lineUserId}?type=income`);
      categoryId = categories[0] && categories[0].id;
    }
    const response = await apiRequest(`/transactions/${lineUserId}`, {
      method: 'POST',
      body: JSON.stringify({ category_id: categoryId, amount: p.amount, type: p.type, description: p.description || undefined, transaction_date: new Date(`${bangkokYmd(p.yesterday ? new Date(Date.now() - 86400000) : undefined)}T12:00:00Z`).toISOString(), channel: 'liff' }),
    });
    qa.modal.hidden = true;
    TAB_LOADERS[currentTab]().catch(() => {});
    toastSavedEntry(response.transaction, response.budget_alert, response.event_budget_alerts || []);
  } catch (error) {
    setAiStatus(qa.status, 'error', plainError(error));
    qa.save.disabled = false;
  }
});

// Home extras load alongside app.js's loadHomeTab (wrapped, so every Home load runs them).
const baseLoadHomeTab = loadHomeTab;
// eslint-disable-next-line no-func-assign
loadHomeTab = async function loadHomeTabRedesign(...args) {
  document.getElementById('home-date').textContent = homeHeaderDate();
  renderHomeToday().catch(() => {});
  const loading = baseLoadHomeTab(...args); // sets homeCycleReport before its first await
  renderAlertBadge().catch(() => {}); // shares the groups / bills reads with the cards
  return loading;
};
TAB_LOADERS.home = () => loadHomeTab();

// ---- Account: Hide amounts on open (saved on this phone) ----
const hideOnOpenSwitch = document.getElementById('setting-hide-on-open');
if (hideOnOpenSwitch) {
  try { hideOnOpenSwitch.checked = localStorage.getItem('hideOnOpen') === '1'; } catch { /* private mode */ }
  hideOnOpenSwitch.addEventListener('change', () => {
    try { localStorage.setItem('hideOnOpen', hideOnOpenSwitch.checked ? '1' : '0'); } catch { /* private mode */ }
    showToast({ title: hideOnOpenSwitch.checked ? 'Amounts start hidden' : 'Amounts start shown', description: 'From your next visit. Tap the eye any time.' });
  });
}

// ---- Summary bar on Budgets / Invest / Tax (handoff 2.2, 2.5, 2.6) ----
// A capsule above the nav: Budgets "Next bill", Invest "Net worth", Tax
// "Documents n of m ready"; the round + (where the tab has one) sits on its
// right. Tapping it scrolls to the detail.
const SUMMARY_TABS = {
  // Financial (History), board: "Spent this cycle ฿x of ฿y", bar, "฿z left · Food is at 93%".
  transactions: async () => {
    const r = (await homeCycleReport.catch(() => null)) || await fetchCycleReport();
    const rows = (r && r.categories) || [];
    const budget = rows.reduce((sum, c) => sum + (c.budget || 0), 0);
    if (!r || !budget) return null;
    const near = rows.filter((c) => c.budget && c.pct >= 90).sort((x, y) => y.pct - x.pct)[0];
    const left = budget - r.expense;
    const sub = [left >= 0 ? `${formatBaht(left)} left` : `${formatBaht(-left)} over`, near ? `${near.name} is at ${near.pct}%` : ''].filter(Boolean).join(' · ');
    return { label: 'Spent', value: `${formatBaht(r.expense)} of ${formatBaht(budget)}`, pct: Math.min(100, Math.round((r.expense / budget) * 100)), over: r.expense > budget, sub, subCls: near || left < 0 ? 'is-near' : '', go: () => switchTab('budgets') };
  },
  // Budgets, board: "Next bill AIS mobile ฿599", "Tue 1 Dec · ฿8,799 due in the next 7 days".
  budgets: async () => {
    const o = await cachedGet(`/recurring/${lineUserId}/overview`).catch(() => null);
    if (!o) return null;
    const goSubs = () => document.getElementById('subs-header')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    const n = o.next;
    if (!n) return (o.items || []).length ? { label: 'Bills', value: 'All paid', sub: 'Nothing due this week', go: goSubs } : null;
    const d = new Date(`${n.next_due}T00:00:00Z`);
    const when = `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MO[d.getUTCMonth()]}`;
    const due7 = o.due_7d && o.due_7d.total ? `${formatBaht(o.due_7d.total)} due this week` : 'Nothing else this week';
    const name = n.description.length > 16 ? `${n.description.slice(0, 15).trim()}…` : n.description; // the bar fits ~28 characters
    return { label: 'Next bill', value: `${name} ${formatBaht(n.amount)}`, sub: `${when} · ${due7}`, go: goSubs };
  },
  networth: () => {
    const v = document.getElementById('networth-total')?.textContent.trim();
    return v && /฿/.test(v) ? { label: 'Net worth', value: v, sub: 'Accounts and goals', go: () => openWealthMoney() } : null; // wealth.js: Your money sheet
  },
  tax: () => {
    const boxes = [...document.querySelectorAll('#tax-docs input[type="checkbox"]')];
    if (!boxes.length) return null;
    const done = boxes.filter((b) => b.checked).length;
    return { label: 'Documents', value: `${done} of ${boxes.length} ready`, pct: Math.round((done / boxes.length) * 100), sub: (typeof taxDockSub === 'function' && taxDockSub()) || 'Filing checklist', go: () => openTaxDocsSheet() }; // tax.js: Filing checklist sheet
  },
};
let summaryGo = null;
let summarySeq = 0;
async function updateSummaryDock() {
  const seq = ++summarySeq;
  const tab = currentTab;
  const dock = document.getElementById('summary-dock');
  const make = SUMMARY_TABS[tab];
  const data = make ? await Promise.resolve(make()).catch(() => null) : null;
  if (seq !== summarySeq || tab !== currentTab) return;
  document.body.classList.toggle('has-summary', Boolean(data));
  dock.hidden = !data;
  if (!data) return;
  document.getElementById('summary-dock-label').textContent = data.label;
  document.getElementById('summary-dock-value').textContent = data.value;
  const bar = document.getElementById('summary-dock-bar');
  bar.hidden = data.pct === undefined;
  if (!bar.hidden) { bar.firstElementChild.style.width = `${data.pct}%`; bar.classList.toggle('is-over', Boolean(data.over)); }
  const sub = document.getElementById('summary-dock-sub');
  sub.hidden = !data.sub;
  sub.textContent = data.sub || '';
  sub.className = `summary-dock-sub${data.subCls ? ` ${data.subCls}` : ''}`;
  document.getElementById('summary-dock-open').setAttribute('aria-label', `${data.label} ${data.value}${data.sub ? `. ${data.sub}` : ''}`);
  summaryGo = data.go;
}
document.getElementById('summary-dock-open').addEventListener('click', () => summaryGo && summaryGo());
for (const tab of Object.keys(SUMMARY_TABS)) {
  const base = TAB_LOADERS[tab];
  TAB_LOADERS[tab] = async (...args) => {
    document.getElementById('summary-dock').hidden = true;
    document.body.classList.remove('has-summary');
    const out = await base(...args);
    setTimeout(updateSummaryDock, 300);
    setTimeout(updateSummaryDock, 1500); // sections that render after the loader resolves
    return out;
  };
}
document.getElementById('tax-docs')?.addEventListener('change', () => { if (currentTab === 'tax') updateSummaryDock(); });

// ---- Tasks + menu (handoff 2.4): Reminder (primary), To-do, Bill to pay, Note ----
function openTasksAddMenu() {
  openActionSheet({
    title: 'Add to Tasks',
    actions: [
      { icon: 'bell', title: 'Reminder', hint: 'At a time, once or repeating', run: () => openTaskModal(null) },
      { icon: 'list', title: 'To-do', hint: 'No time, stays on your list', run: () => {
        openTaskModal(null);
        if (typeof setTaskPreset === 'function') setTaskPreset('todo');
        else { t.dateInput.value = ''; t.timeInput.value = ''; }
      } },
      { icon: 'banknote', title: 'Bill to pay', hint: 'Monthly at 09:00, marked Important', run: () => {
        openTaskModal(null);
        t.title.value = 'Pay ';
        t.timeInput.value = '09:00';
        if (!t.dateInput.value) t.dateInput.value = bangkokYmd();
        t.repeat.value = 'monthly';
        setRepeatMode('repeat');
        setImportance(1);
        setTimeout(() => { t.title.focus(); t.title.setSelectionRange(4, 4); }, 60);
      } },
      { icon: 'file-text', title: 'Note', hint: 'Saved to today', run: () => openNoteModal(null) },
    ],
  });
}

// ---- Offline bar (board MuekStates) ----
// A bar at the top while the phone is offline; what's on screen stays, and
// anything that needs the network says so when tapped (apiRequest errors).
const offlineBar = document.createElement('div');
offlineBar.id = 'offline-bar';
offlineBar.className = 'offline-bar';
offlineBar.setAttribute('role', 'status');
offlineBar.hidden = navigator.onLine !== false;
offlineBar.textContent = 'You’re offline. What you see may be out of date; saving needs a connection.';
document.body.prepend(offlineBar);
window.addEventListener('offline', () => { offlineBar.hidden = false; });
window.addEventListener('online', () => {
  offlineBar.hidden = true;
  getCache.clear();
  TAB_LOADERS[currentTab]().catch(() => {});
});
