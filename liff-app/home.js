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
document.getElementById('home-date').textContent = homeDateLine();

// ---- Round actions ----
document.getElementById('home-expense').addEventListener('click', () => openAddExpenseModal('expense').catch((e) => showError(plainError(e))));
document.getElementById('home-income').addEventListener('click', () => openAddExpenseModal('income').catch((e) => showError(plainError(e))));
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
    { key: 'line', title: 'Sign in with LINE', meta: 'Done when you opened Muek', done: true, go: () => {} },
    { key: 'accounts', title: 'Add your accounts', meta: 'Bank, card, e-wallet or cash', done: accounts.length > 0, go: () => switchTab('networth') },
    { key: 'cycle', title: 'Set your billing cycle', meta: 'The day your month starts', done: cycleSet, go: () => { switchTab('settings'); try { localStorage.setItem('cycleConfirmed', '1'); } catch { /* private mode */ } setTimeout(() => document.getElementById('setting-cycle-day')?.focus(), 300); } },
    { key: 'budget', title: 'Set a monthly budget', meta: 'On a category in Budgets', done: Boolean(report && report.categories.some((r) => r.budget)), go: () => switchTab('budgets') },
    { key: 'reminders', title: 'Get reminders in LINE', meta: 'Set your first reminder', done: rem.length > 0, go: () => { switchTab('tasks'); if (typeof openTaskModal === 'function') openTaskModal(null); } },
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
    <span class="row-main"><span class="row-title">${escapeHtml(x.title)}</span><span class="row-meta">${x.done ? 'Done' : escapeHtml(x.meta)}</span></span>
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
  const open = (data.reminders || []).filter((r) => r.status === 'open');
  const items = open.filter((r) => !r.remind_at || new Date(r.remind_at) < dayEnd)
    .sort((a, b) => (a.remind_at ? new Date(a.remind_at) : dayEnd) - (b.remind_at ? new Date(b.remind_at) : dayEnd)).slice(0, 5);
  wrap.hidden = items.length === 0;
  const list = document.getElementById('home-today-list');
  list.innerHTML = items.map((r) => {
    const overdue = r.remind_at && new Date(r.remind_at) < dayStart;
    const when = !r.remind_at ? 'To-do' : overdue ? `Overdue · ${homeDateLine(new Date(r.remind_at))}` : new Date(new Date(r.remind_at).getTime() + 7 * 3600000).toISOString().slice(11, 16);
    return `<li class="row today-row"><button type="button" class="today-tick" data-today-done="${r.id}" aria-label="Mark ${escapeHtml(r.title)} done"><span aria-hidden="true"></span></button>
      <span class="row-main"><span class="row-title">${escapeHtml(r.title)}</span><span class="row-meta${overdue ? ' amount-over' : ''}">${escapeHtml(when)}</span></span></li>`;
  }).join('');
  list.querySelectorAll('[data-today-done]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.dataset.todayDone;
    const row = b.closest('li');
    const title = row.querySelector('.row-title').textContent;
    b.disabled = true;
    try {
      await apiRequest(`/reminders/${lineUserId}/${id}/done`, { method: 'POST' });
      row.classList.add('is-done');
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
  list.innerHTML = alertsCache.map((a, i) => `<li><button type="button" class="row" data-alert="${i}"><span class="row-main"><span class="row-title${a.bad ? ' amount-over' : ''}">${escapeHtml(a.title)}</span><span class="row-meta">${escapeHtml(a.meta || '')}</span></span><span class="row-chev" aria-hidden="true">${lucide('chevron-right')}</span></button></li>`).join('');
  list.querySelectorAll('[data-alert]').forEach((b) => b.addEventListener('click', () => { modal.hidden = true; alertsCache[Number(b.dataset.alert)].go(); }));
});
document.getElementById('alerts-close').addEventListener('click', () => { document.getElementById('alerts-modal').hidden = true; });

// ---- Search everything ----
let searchSeq = 0;
let searchTimer = null;
const searchInput = document.getElementById('search-everything');
document.getElementById('home-search').addEventListener('click', () => {
  document.getElementById('search-modal').hidden = false;
  document.getElementById('search-results').innerHTML = '';
  searchInput.value = '';
  setTimeout(() => searchInput.focus(), 50);
});
document.getElementById('search-close').addEventListener('click', () => { document.getElementById('search-modal').hidden = true; });
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 250);
});
async function runSearch() {
  const q = searchInput.value.trim();
  const seq = ++searchSeq;
  const status = document.getElementById('search-status');
  const box = document.getElementById('search-results');
  if (q.length < 2) { box.innerHTML = ''; status.hidden = true; return; }
  setAiStatus(status, 'working', 'Searching…');
  try {
    const { groups } = await apiRequest(`/search/${lineUserId}?q=${encodeURIComponent(q)}`);
    if (seq !== searchSeq) return;
    status.hidden = groups.length > 0;
    if (!groups.length) { status.textContent = `Nothing matches “${q}”.`; status.removeAttribute('data-state'); status.hidden = false; }
    box.innerHTML = groups.map((g) => `<section class="search-group"><h3 class="sheet-section">${escapeHtml(g.title)} <span class="row-meta">${g.items.length}</span></h3>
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
const QA_EXAMPLES = { expense: ['coffee 60', 'grab 120', 'ข้าว 45'], income: ['Ann 500', 'refund 1200', 'sold a shirt 350'] };
function setQaType(type) {
  qa.type = type;
  for (const b of document.querySelectorAll('[data-qa-type]')) b.setAttribute('aria-selected', String(b.dataset.qaType === type));
  document.getElementById('quick-add-examples').innerHTML = QA_EXAMPLES[type].map((x) => `<button type="button" class="chip" data-qa-example="${escapeHtml(x)}">${escapeHtml(x)}</button>`).join('');
  qa.input.placeholder = QA_EXAMPLES[type][0];
  if (qa.input.value.trim()) readQuickAdd();
}
function openQuickAdd() {
  qa.modal.hidden = false;
  qa.input.value = '';
  qa.parsed = null;
  qa.save.disabled = true;
  qa.trace.hidden = true;
  qa.status.hidden = true;
  setQaType('expense');
  setTimeout(() => qa.input.focus(), 50);
}
document.getElementById('quick-add-open').addEventListener('click', openQuickAdd);
document.getElementById('quick-add-cancel').addEventListener('click', () => { qa.modal.hidden = true; });
for (const b of document.querySelectorAll('[data-qa-type]')) b.addEventListener('click', () => setQaType(b.dataset.qaType));
document.getElementById('quick-add-examples').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-qa-example]');
  if (!chip) return;
  qa.input.value = chip.dataset.qaExample;
  readQuickAdd();
});
qa.input.addEventListener('input', () => { clearTimeout(qa.timer); qa.timer = setTimeout(readQuickAdd, 400); });
qa.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !qa.save.disabled) { e.preventDefault(); qa.save.click(); } });

async function readQuickAdd() {
  const text = qa.input.value.trim();
  const seq = ++qa.seq;
  qa.parsed = null;
  qa.save.disabled = true;
  if (!text) { qa.trace.hidden = true; qa.status.hidden = true; return; }
  setAiStatus(qa.status, 'working', 'Reading…');
  try {
    const r = await apiRequest(`/voice/${lineUserId}/parse-text`, { method: 'POST', body: JSON.stringify({ text, type: qa.type === 'income' ? 'income' : undefined }) });
    if (seq !== qa.seq) return;
    if (r.kind === 'reminder') {
      qa.parsed = { kind: 'reminder', text };
      setAiStatus(qa.status, 'done', 'This looks like a reminder. Save opens it in Tasks.');
      qa.trace.hidden = true;
      qa.save.textContent = 'Open in Tasks';
      qa.save.disabled = false;
      return;
    }
    qa.save.textContent = 'Save';
    if (r.kind !== 'entry') {
      setAiStatus(qa.status, 'error', `No amount found. Try “${QA_EXAMPLES[qa.type][0]}”.`);
      qa.trace.hidden = true;
      return;
    }
    const e = r.entry;
    qa.parsed = { kind: 'entry', ...e, type: qa.type === 'income' ? 'income' : e.type };
    qa.status.hidden = true;
    const accountName = document.querySelector('#field-account option:checked')?.textContent;
    const rowsHtml = [
      ['Type', qa.parsed.type === 'income' ? 'Income' : 'Expense'],
      ['Amount', qa.parsed.type === 'income' ? formatBaht(e.amount, { sign: true }) : formatBaht(e.amount)],
      ['Category', e.category_name || 'Auto'],
      ['Date', 'Today'],
      ['Account', accountName && accountName !== 'No account' ? accountName : 'No account'],
    ].map(([k, v]) => `<li class="row qa-row"><span class="row-main"><span class="row-meta">${k}</span></span><span class="row-end"><span class="row-value">${escapeHtml(v)}</span></span></li>`).join('');
    qa.rows.innerHTML = rowsHtml;
    qa.trace.hidden = false;
    qa.save.disabled = false;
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
      body: JSON.stringify({ category_id: categoryId, amount: p.amount, type: p.type, description: p.description || undefined, transaction_date: new Date(`${bangkokYmd()}T12:00:00Z`).toISOString(), channel: 'liff' }),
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
  document.getElementById('home-date').textContent = homeDateLine();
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
  budgets: () => {
    const next = document.getElementById('subs-next');
    const text = next && !document.getElementById('subs-hero')?.hidden ? next.textContent.trim() : '';
    return text ? { label: 'Next bill', value: text, go: () => document.getElementById('subs-header')?.scrollIntoView({ block: 'start', behavior: 'smooth' }) } : null;
  },
  networth: () => {
    const v = document.getElementById('networth-total')?.textContent.trim();
    return v && /฿/.test(v) ? { label: 'Net worth', value: v, go: () => document.getElementById('accounts-list')?.scrollIntoView({ block: 'start', behavior: 'smooth' }) } : null;
  },
  tax: () => {
    const boxes = [...document.querySelectorAll('#tax-docs input[type="checkbox"]')];
    if (!boxes.length) return null;
    return { label: 'Filing checklist', value: `Documents ${boxes.filter((b) => b.checked).length} of ${boxes.length} ready`, go: () => document.getElementById('tax-docs-title')?.scrollIntoView({ block: 'start', behavior: 'smooth' }) };
  },
};
let summaryGo = null;
function updateSummaryDock() {
  const dock = document.getElementById('summary-dock');
  const make = SUMMARY_TABS[currentTab];
  const data = make ? make() : null;
  document.body.classList.toggle('has-summary', Boolean(data));
  dock.hidden = !data;
  if (!data) return;
  document.getElementById('summary-dock-label').textContent = data.label;
  document.getElementById('summary-dock-value').textContent = data.value;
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
