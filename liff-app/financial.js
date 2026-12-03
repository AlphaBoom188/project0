// Financial (MUEK_REDESIGN_HANDOFF.md 2.5): History account tabs and the
// full-screen entry page. Loaded after tasksviews.js; shares app.js globals.

// ---- History: account tabs (All, KBank, TrueMoney, Cash, ...; fade at the right) ----
// One tap filters History to that account (the same filter as the account
// sheet, txnAccountIds); "All" clears it.
async function renderAccountTabs() {
  const row = document.getElementById('txn-account-tabs');
  if (!row) return;
  const { accounts } = await cachedGet(`/accounts/${lineUserId}`).catch(() => ({ accounts: [] }));
  row.hidden = accounts.length === 0;
  if (!accounts.length) return;
  const sel = txnAccountIds.length === 1 ? txnAccountIds[0] : txnAccountIds.length ? 'many' : 'all';
  row.innerHTML = `<button type="button" class="acct-tab" data-acct-tab="all" aria-pressed="${sel === 'all'}">All</button>${accounts.map((a) => `<button type="button" class="acct-tab" data-acct-tab="${a.id}" aria-pressed="${sel === a.id}">${escapeHtml(a.account_name)}</button>`).join('')}`;
}
document.getElementById('txn-account-tabs')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-acct-tab]');
  if (!b) return;
  applyAccountFilter(b.dataset.acctTab === 'all' ? [] : [b.dataset.acctTab]);
});
const baseTxnTabLoader = TAB_LOADERS.transactions;
TAB_LOADERS.transactions = async (...args) => {
  const out = await baseTxnTabLoader(...args);
  renderAccountTabs().catch(() => {});
  return out;
};

// ---- History: header search, type chips, balance hero, day cards (final boards, MoneyC) ----
// The search button opens the tools panel (search, period, account and
// category filters, Import or export); closing it clears the search text.
function setTxnTools(on) {
  const panel = document.getElementById('txn-tools');
  const btn = document.getElementById('txn-search-toggle');
  if (!panel || !btn) return;
  panel.hidden = !on;
  btn.setAttribute('aria-pressed', String(on));
  if (on) { setTimeout(() => el.txnSearch.focus({ preventScroll: true }), 30); return; }
  if (el.txnSearch.value) { el.txnSearch.value = ''; loadTransactionsTab().catch(() => {}); }
}
document.getElementById('txn-search-toggle')?.addEventListener('click', () => setTxnTools(document.getElementById('txn-tools').hidden));
document.getElementById('budget-search-toggle')?.addEventListener('click', () => { switchTab('transactions'); setTxnTools(true); });
document.getElementById('txn-type-chips')?.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-type-chip]');
  if (chip) { el.txnFilterType.value = chip.dataset.typeChip; loadTransactionsTab().catch((error) => showError(error.message)); return; }
  if (e.target.closest('#txn-cat-chip')) { document.getElementById('txn-filter-category').value = ''; loadTransactionsTab().catch((error) => showError(error.message)); }
});

// Filters that live behind the search button show as removable chips under
// it, so a filtered list never looks like the whole history.
const X16 = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
async function renderActiveFilters() {
  const row = document.getElementById('txn-active-filters');
  if (!row) return;
  const chips = [];
  const q = el.txnSearch.value.trim();
  if (q) chips.push({ key: 'q', label: `“${q}”` });
  if (txnRange.mode !== 'cycle' || txnRange.offset !== 0) chips.push({ key: 'range', label: txnRange.mode === 'cycle' ? el.txnPeriodLabel.textContent : { '3months': 'Last 3 months', all: 'All time', custom: 'Custom dates' }[txnRange.mode] });
  if (txnAccountIds.length) {
    const { accounts } = await cachedGet(`/accounts/${lineUserId}`).catch(() => ({ accounts: [] }));
    chips.push({ key: 'acct', label: txnAccountIds.length === 1 ? (accounts.find((a) => a.id === txnAccountIds[0])?.account_name || '1 account') : `${txnAccountIds.length} accounts` });
  }
  row.hidden = chips.length === 0;
  row.innerHTML = chips.map((c) => `<button type="button" class="hist-chip hist-cat-chip" data-clear="${c.key}" aria-label="Remove filter: ${escapeHtml(c.label)}"><span>${escapeHtml(c.label)}</span>${X16}</button>`).join('');
}
document.getElementById('txn-active-filters')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-clear]');
  if (!b) return;
  if (b.dataset.clear === 'q') el.txnSearch.value = '';
  if (b.dataset.clear === 'range') { txnRange.mode = 'cycle'; txnRange.offset = 0; }
  if (b.dataset.clear === 'acct') txnAccountIds = [];
  loadTransactionsTab().catch((error) => showError(error.message));
});

function renderHistoryChips() {
  renderActiveFilters().catch(() => {});
  const type = el.txnFilterType.value;
  for (const b of document.querySelectorAll('#txn-type-chips [data-type-chip]')) b.setAttribute('aria-pressed', String(b.dataset.typeChip === type));
  const sel = document.getElementById('txn-filter-category');
  const chip = document.getElementById('txn-cat-chip');
  chip.hidden = !sel.value || type === 'investments';
  if (sel.value) document.getElementById('txn-cat-chip-label').textContent = (sel.selectedOptions[0]?.textContent || 'Category').replace(/ \(income\)$/, '');
}

// Money in and out for the shown entries. With one account picked, a transfer
// into it counts as in and one out of it as out; across accounts transfers net out.
function histFlow(t) {
  const n = parseFloat(t.amount) || 0;
  if (t.type === 'income') return n;
  if (t.type === 'expense') return -n;
  if (txnAccountIds.length === 1) {
    if (t.to_account_id === txnAccountIds[0]) return n;
    if (t.from_account_id === txnAccountIds[0]) return -n;
  }
  return 0;
}

const HIST_WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HIST_MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function histDayLabel(d) {
  const now = new Date();
  const base = `${HIST_WD[d.getDay()]} ${d.getDate()} ${HIST_MO[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ''}`;
  return d.toDateString() === now.toDateString() ? `Today · ${base}` : base;
}

// One inset card per day: "Today · Sun 29 Nov" and the day's net above it,
// rows with an initial tile.
function renderHistoryList(txns) {
  const list = el.txnFullList;
  list.innerHTML = '';
  el.txnEmptyState.hidden = txns.length > 0;
  list.hidden = txns.length === 0;
  const days = new Map();
  for (const t of txns) {
    const d = new Date(t.transaction_date);
    const k = d.toDateString();
    if (!days.has(k)) days.set(k, { d, items: [] });
    days.get(k).items.push(t);
  }
  for (const { d, items } of days.values()) {
    const net = items.reduce((a, t) => a + histFlow(t), 0);
    const head = document.createElement('li');
    head.className = 'transaction-day-header';
    head.innerHTML = `<span>${escapeHtml(histDayLabel(d))}</span><span class="transaction-day-total">${formatBaht(net, { sign: true })}</span>`;
    list.appendChild(head);
    items.forEach((t, i) => {
      const row = buildTransactionRow(t, true);
      const tile = row.querySelector('.cat-tile');
      const name = (t.description || (t.type === 'transfer' ? 'Transfer' : t.categories?.name) || '?').trim();
      if (tile) tile.outerHTML = `<span class="cat-tile hist-ini" aria-hidden="true">${escapeHtml(Array.from(name)[0].toUpperCase())}</span>`;
      if (i === 0) row.classList.add('is-first');
      if (i === items.length - 1) row.classList.add('is-last');
      list.appendChild(row);
    });
  }
  renderHistoryChips();
  renderHistoryHero(txns).catch(() => {});
}

// "All accounts · balance", the balance, "In ฿x · out ฿y this cycle".
let histHeroSeq = 0;
async function renderHistoryHero(txns) {
  const seq = ++histHeroSeq;
  const inSum = txns.reduce((a, t) => a + Math.max(0, histFlow(t)), 0);
  const outSum = txns.reduce((a, t) => a + Math.max(0, -histFlow(t)), 0);
  const when = txnRange.mode === 'cycle' ? (txnRange.offset === 0 ? 'this cycle' : el.txnPeriodLabel.textContent) : { '3months': 'last 3 months', all: 'all time', custom: 'custom dates' }[txnRange.mode];
  const { accounts } = await cachedGet(`/accounts/${lineUserId}`).catch(() => ({ accounts: [] }));
  if (seq !== histHeroSeq) return;
  const cap = document.getElementById('hist-cap');
  const big = document.getElementById('hist-big');
  const sub = document.getElementById('hist-sub');
  sub.textContent = `In ${formatBaht(inSum)} · out ${formatBaht(outSum)} ${when}`;
  if (!accounts.length) { cap.textContent = 'Spent'; big.textContent = formatBaht(outSum); sub.textContent = `In ${formatBaht(inSum)} ${when}`; return; }
  const picked = txnAccountIds.length ? accounts.filter((a) => txnAccountIds.includes(a.id)) : accounts.filter((a) => a.account_type !== 'credit_card');
  const bal = picked.reduce((a, x) => a + (parseFloat(x.balance) || 0), 0);
  const card = picked.length === 1 && picked[0].account_type === 'credit_card';
  cap.textContent = txnAccountIds.length === 0 ? 'All accounts · balance' : picked.length === 1 ? `${picked[0].account_name} · ${card ? 'owed' : 'balance'}` : `${picked.length} accounts · balance`;
  big.textContent = formatBaht(card ? Math.abs(bal) : bal);
  if (amountsHidden && typeof maskAmountsIn === 'function') maskAmountsIn(document.getElementById('hist-hero'));
}

// ---- Entry page (tap any row) ----
// Editable amount, title, category chips, account chips; Split with a LINE
// group, Repeat every month, Add again, Delete; "Save changes" full width at
// the bottom, disabled until something changes; Undo puts the old values back
// (the server corrects balances on every edit, PUT /transactions).
const ep = { t: null, cats: [], accounts: [], form: null, built: false };

function buildEntryPage() {
  if (ep.built) return;
  ep.built = true;
  const wrap = document.createElement('div');
  wrap.innerHTML = `<div id="entry-page" class="modal fin-page entry-page" role="dialog" aria-modal="true" aria-labelledby="entry-page-title" hidden>
    <div class="modal-content">
      <div class="fin-page-bar"><button type="button" class="icon-button sheet-close fin-back" id="entry-page-close" aria-label="Back"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button><h2 class="fin-page-title" id="entry-page-title">Entry</h2><span class="fin-back-space" aria-hidden="true"></span></div>
      <div class="fin-page-body">
        <label class="entry-amount"><span class="sr-only">Amount</span><span class="entry-sign" id="entry-page-sign" aria-hidden="true"></span><span class="entry-baht" aria-hidden="true">฿</span><input type="number" inputmode="decimal" step="0.01" min="0" id="entry-page-amount" /></label>
        <p class="entry-when" id="entry-page-when"></p>
        <h3 class="sheet-section">Details</h3>
        <div class="entry-details">
          <label class="entry-field"><span>Title</span><input type="text" id="entry-page-desc" maxlength="200" autocomplete="off" placeholder="Add a title" /></label>
          <label class="entry-field"><span>Date</span><input type="date" id="entry-page-date" /></label>
        </div>
        <h3 class="sheet-section">Category</h3>
        <div class="chip-row entry-chips" id="entry-page-cats"></div>
        <h3 class="sheet-section" id="entry-page-acct-title">Account</h3>
        <div class="chip-row entry-chips" id="entry-page-accts"></div>
        <div class="card card-flush sheet-card entry-actions">
          <button type="button" class="row" id="entry-page-split"><span class="entry-act-icon" aria-hidden="true">${lucide('users', 20)}</span><span class="row-main"><span class="row-title">Split with a LINE group</span><span class="row-meta">Each person gets a PromptPay link</span></span></button>
          <button type="button" class="row" id="entry-page-repeat"><span class="entry-act-icon" aria-hidden="true">${lucide('repeat', 20)}</span><span class="row-main"><span class="row-title">Repeat every month</span><span class="row-meta">Logs itself on this day each month</span></span></button>
          <button type="button" class="row" id="entry-page-again"><span class="entry-act-icon" aria-hidden="true">${lucide('rotate-ccw', 20)}</span><span class="row-main"><span class="row-title">Add again</span><span class="row-meta">Same entry, dated today</span></span></button>
          <button type="button" class="row is-danger" id="entry-page-delete"><span class="entry-act-icon" aria-hidden="true">${lucide('trash', 20)}</span><span class="row-main"><span class="row-title">Delete entry</span><span class="row-meta">You can undo it</span></span></button>
        </div>
        <p class="modal-error" id="entry-page-error" hidden></p>
      </div>
      <div class="fin-page-foot"><button type="button" class="btn btn-lg btn-block" id="entry-page-save" disabled>No changes yet</button></div>
    </div>
  </div>`;
  document.body.appendChild(wrap.firstElementChild);
  if (typeof addSheetCloseButtons === 'function') addSheetCloseButtons();
  const page = document.getElementById('entry-page');
  document.getElementById('entry-page-close').addEventListener('click', () => { page.hidden = true; });
  for (const id of ['entry-page-amount', 'entry-page-desc', 'entry-page-date']) document.getElementById(id).addEventListener('input', entryPageDirty);
  document.getElementById('entry-page-cats').addEventListener('click', (e) => { const b = e.target.closest('[data-ep-cat]'); if (b) { ep.form.category_id = b.dataset.epCat; renderEntryChips(); entryPageDirty(); } });
  document.getElementById('entry-page-accts').addEventListener('click', (e) => { const b = e.target.closest('[data-ep-acct]'); if (b) { ep.form.account = b.dataset.epAcct || null; renderEntryChips(); entryPageDirty(); } });
  document.getElementById('entry-page-save').addEventListener('click', saveEntryPage);
  document.getElementById('entry-page-split').addEventListener('click', () => { page.hidden = true; openSplitSheet({ amount: Number(ep.t.amount), title: ep.t.description || ep.t.categories?.name || '' }); });
  document.getElementById('entry-page-again').addEventListener('click', () => { page.hidden = true; addEntryAgain(ep.t); });
  document.getElementById('entry-page-delete').addEventListener('click', () => { page.hidden = true; deleteEntry(ep.t); });
  document.getElementById('entry-page-repeat').addEventListener('click', repeatEntryMonthly);
}

const epAccountOf = (t) => (t.type === 'income' ? t.to_account_id : t.from_account_id) || null;

function renderEntryChips() {
  document.getElementById('entry-page-cats').innerHTML = ep.cats.map((c) => `<button type="button" class="chip" data-ep-cat="${c.id}" aria-pressed="${ep.form.category_id === c.id}">${escapeHtml(c.name)}</button>`).join('');
  document.getElementById('entry-page-accts').innerHTML = `<button type="button" class="chip" data-ep-acct="" aria-pressed="${!ep.form.account}">No account</button>${ep.accounts.map((a) => `<button type="button" class="chip" data-ep-acct="${a.id}" aria-pressed="${ep.form.account === a.id}">${escapeHtml(a.account_name)}</button>`).join('')}`;
}

function entryPageChanges() {
  const t = ep.t;
  const amount = Number(document.getElementById('entry-page-amount').value);
  const desc = document.getElementById('entry-page-desc').value.trim();
  const date = document.getElementById('entry-page-date').value;
  const body = {};
  if (amount > 0 && Math.abs(amount - Number(t.amount)) >= 0.005) body.amount = amount;
  if (desc !== (t.description || '')) body.description = desc || null;
  if (date && date !== bangkokYmd(new Date(t.transaction_date))) body.transaction_date = new Date(`${date}T12:00:00Z`).toISOString();
  if ((ep.form.category_id || null) !== (t.category_id || null) && ep.form.category_id) body.category_id = ep.form.category_id;
  if ((ep.form.account || null) !== epAccountOf(t)) body[t.type === 'income' ? 'to_account_id' : 'from_account_id'] = ep.form.account || null;
  return body;
}
function entryPageDirty() {
  const amount = Number(document.getElementById('entry-page-amount').value);
  const save = document.getElementById('entry-page-save');
  save.disabled = !(amount > 0) || Object.keys(entryPageChanges()).length === 0;
  save.textContent = save.disabled ? 'No changes yet' : 'Save changes';
}

async function openEntryPage(t) {
  buildEntryPage();
  ep.t = t;
  ep.form = { category_id: t.category_id || null, account: epAccountOf(t) };
  document.getElementById('entry-page-title').textContent = t.type === 'income' ? 'Income' : 'Expense';
  document.getElementById('entry-page-amount').value = Number(t.amount);
  document.getElementById('entry-page-desc').value = t.description || '';
  document.getElementById('entry-page-date').value = bangkokYmd(new Date(t.transaction_date));
  document.getElementById('entry-page-error').hidden = true;
  document.getElementById('entry-page-repeat').hidden = t.type !== 'expense';
  document.getElementById('entry-page-split').hidden = t.type !== 'expense';
  document.getElementById('entry-page-save').disabled = true;
  document.getElementById('entry-page-save').textContent = 'No changes yet';
  document.getElementById('entry-page-sign').textContent = t.type === 'income' ? '+' : '\u2212';
  document.getElementById('entry-page-sign').classList.toggle('is-income', t.type === 'income');
  const when = new Date(t.transaction_date);
  const how = t.thumbnail_url ? 'Receipt scan' : t.slip_hash && String(t.slip_hash).startsWith('stmt:') ? 'Bank statement' : t.slip_hash && String(t.slip_hash).startsWith('csv:') ? 'CSV import' : '';
  document.getElementById('entry-page-when').textContent = [histDayLabel(when).replace(/^Today · /, ''), when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), how].filter(Boolean).join(' · ');
  document.getElementById('entry-page').hidden = false;
  const [cats, accts] = await Promise.all([
    cachedGet(`/categories/${lineUserId}?type=${t.type}`).catch(() => ({ categories: [] })),
    cachedGet(`/accounts/${lineUserId}`).catch(() => ({ accounts: [] })),
  ]);
  if (ep.t !== t) return;
  ep.cats = cats.categories || [];
  ep.accounts = (accts.accounts || []).filter((a) => t.type !== 'income' || a.account_type !== 'credit_card');
  document.getElementById('entry-page-acct-title').hidden = ep.accounts.length === 0;
  document.getElementById('entry-page-accts').hidden = ep.accounts.length === 0;
  renderEntryChips();
}

async function saveEntryPage() {
  const t = ep.t;
  const body = entryPageChanges();
  if (!Object.keys(body).length) return;
  const save = document.getElementById('entry-page-save');
  save.disabled = true;
  const undoBody = {};
  for (const k of Object.keys(body)) undoBody[k] = k === 'description' ? t.description || null : k === 'from_account_id' || k === 'to_account_id' ? t[k] || null : t[k];
  try {
    const r = await apiRequest(`/transactions/${lineUserId}/${t.id}`, { method: 'PUT', body: JSON.stringify(body) });
    document.getElementById('entry-page').hidden = true;
    refreshAfterEntryChange();
    const nt = r.transaction || t;
    showToast({ title: 'Changes saved', description: `${nt.description || nt.categories?.name || 'Entry'} · ${formatBaht(nt.amount)}`, undo: async () => {
      await apiRequest(`/transactions/${lineUserId}/${t.id}`, { method: 'PUT', body: JSON.stringify(undoBody) });
      showToast({ title: 'Change undone' });
      refreshAfterEntryChange();
    } });
  } catch (error) {
    const err = document.getElementById('entry-page-error');
    err.textContent = plainError(error);
    err.hidden = false;
    save.disabled = false;
  }
}

async function repeatEntryMonthly() {
  const t = ep.t;
  const day = Number(bangkokYmd(new Date(t.transaction_date)).slice(8));
  const [y, m] = bangkokYmd().split('-').map(Number);
  const next = new Date(Date.UTC(y, m, Math.min(day, 28), 5)).toISOString();
  try {
    await apiRequest(`/recurring/${lineUserId}`, { method: 'POST', body: JSON.stringify({ category_id: t.category_id, amount: Number(t.amount), type: t.type, description: t.description || t.categories?.name || 'Repeat payment', frequency: 'monthly', start_date: next, from_account_id: t.from_account_id || undefined }) });
    document.getElementById('entry-page').hidden = true;
    showToast({ title: 'Repeats every month', description: `${t.description || 'This entry'} logs itself from next month. Change it in Budgets › Subscriptions.` });
  } catch (error) {
    const err = document.getElementById('entry-page-error');
    err.textContent = plainError(error);
    err.hidden = false;
  }
}

// Expense and income rows open the entry page; transfers and allocations keep their sheets.
const baseOpenEntrySheetFinancial = openEntrySheet;
// eslint-disable-next-line no-func-assign
openEntrySheet = function openEntryPageOrSheet(t) {
  if (!t || t._allocation || t.type === 'transfer') return baseOpenEntrySheetFinancial(t);
  return openEntryPage(t);
};

// ---- Invest › holding page: Buy / Sell / Dividend (redesign 2.6) ----
document.getElementById('holding-buy')?.addEventListener('click', () => { openLotModal(null); setLotSide('buy'); });
document.getElementById('holding-sell')?.addEventListener('click', () => { openLotModal(null); setLotSide('sell'); });
// A dividend received is income into your account: the Add sheet, filled in.
document.getElementById('holding-dividend')?.addEventListener('click', async () => {
  const h = detailHolding;
  if (!h) return;
  document.getElementById('holding-detail-modal').hidden = true;
  await openAddExpenseModal('income');
  el.fieldDescription.value = `Dividend · ${h.name || h.symbol}`;
  setTimeout(() => el.fieldAmount.focus(), 50);
});
