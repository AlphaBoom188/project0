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
  wrap.innerHTML = `<div id="entry-page" class="modal modal-full entry-page" hidden>
    <div class="modal-content">
      <h2 class="sheet-title" id="entry-page-title">Entry</h2>
      <label class="entry-amount"><span class="sr-only">Amount</span><span class="entry-baht" aria-hidden="true">฿</span><input type="number" inputmode="decimal" step="0.01" min="0" id="entry-page-amount" /></label>
      <label class="field">Title<input type="text" id="entry-page-desc" maxlength="200" autocomplete="off" /></label>
      <label class="field">Date<input type="date" id="entry-page-date" /></label>
      <h3 class="sheet-section">Category</h3>
      <div class="chip-row" id="entry-page-cats"></div>
      <h3 class="sheet-section" id="entry-page-acct-title">Account</h3>
      <div class="chip-row" id="entry-page-accts"></div>
      <div class="card card-flush sheet-card entry-actions">
        <button type="button" class="row" id="entry-page-split"><span class="cat-tile" aria-hidden="true">${lucide('users', 18)}</span><span class="row-main"><span class="row-title">Split with a LINE group</span><span class="row-meta">Start a bill with this amount</span></span></button>
        <button type="button" class="row" id="entry-page-repeat"><span class="cat-tile" aria-hidden="true">${lucide('repeat', 18)}</span><span class="row-main"><span class="row-title">Repeat every month</span><span class="row-meta">Logs itself on this day each month</span></span></button>
        <button type="button" class="row" id="entry-page-again"><span class="cat-tile" aria-hidden="true">${lucide('rotate-ccw', 18)}</span><span class="row-main"><span class="row-title">Add again</span><span class="row-meta">Same entry, dated today</span></span></button>
        <button type="button" class="row is-danger" id="entry-page-delete"><span class="cat-tile" aria-hidden="true">${lucide('trash', 18)}</span><span class="row-main"><span class="row-title">Delete</span><span class="row-meta">You can undo it</span></span></button>
      </div>
      <p class="modal-error" id="entry-page-error" hidden></p>
      <div class="entry-foot">
        <button type="button" class="btn btn-lg" id="entry-page-save" disabled>Save changes</button>
        <button type="button" class="btn btn-ghost btn-block" id="entry-page-close">Back</button>
      </div>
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
  document.getElementById('entry-page-save').disabled = !(amount > 0) || Object.keys(entryPageChanges()).length === 0;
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
