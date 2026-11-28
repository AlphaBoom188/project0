// v6 two-layer actions (LIFF_V6_EMBER_MUEK.md section 4): one tap opens a
// sheet of choices, the next tap acts. Loaded after app.js and shares its
// globals. Every option opens something that exists today; when a target
// doesn't exist, the option is left out (no dead ends).

// ---- Generic option sheet ----
// actions: [{ icon, title, hint, danger?, run }]. run() is called in the tap's
// own tick, so an option may open a file picker (iOS blocks it otherwise).
const actionSheet = {
  modal: document.getElementById('action-sheet'),
  title: document.getElementById('action-sheet-title'),
  summary: document.getElementById('action-sheet-summary'),
  list: document.getElementById('action-sheet-list'),
};

function openActionSheet({ title, summaryHtml = '', actions }) {
  actionSheet.title.textContent = title;
  actionSheet.summary.innerHTML = summaryHtml;
  actionSheet.summary.hidden = !summaryHtml;
  actionSheet.list.innerHTML = '';
  for (const action of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `row${action.danger ? ' is-danger' : ''}`;
    button.innerHTML = `<span class="cat-tile" aria-hidden="true">${lucide(action.icon, 20)}</span>
      <span class="row-main"><span class="row-title">${escapeHtml(action.title)}</span><span class="row-meta">${escapeHtml(action.hint)}</span></span>`;
    button.addEventListener('click', () => {
      actionSheet.modal.hidden = true;
      if (action.sync) { action.run(); return; } // opens a picker: stay in the tap's tick
      Promise.resolve().then(() => action.run()).catch((error) => showError(plainError(error)));
    });
    actionSheet.list.appendChild(button);
  }
  actionSheet.modal.hidden = false;
}
document.getElementById('action-sheet-cancel').addEventListener('click', () => { actionSheet.modal.hidden = true; });

// ---- 1. + on Home and History: what do you want to add? ----
const addMenuModal = document.getElementById('add-menu-modal');
function openAddMenu() { addMenuModal.hidden = false; }
document.getElementById('add-menu-cancel').addEventListener('click', () => { addMenuModal.hidden = true; });
const ADD_MENU = {
  expense: () => openAddExpenseModal('expense'),
  income: () => openAddExpenseModal('income'),
  transfer: () => openTransferModal(),
  scan: () => { document.getElementById('scan-choice-modal').hidden = false; },
  // The tile tap is the user gesture the mic needs, so recording starts at once.
  speak: () => openAddExpenseModal('expense').then(() => el.voiceButton.click()),
  slips: () => { openSlipImport(); document.getElementById('slip-files').click(); }, // same tick as the tap
};
for (const tile of document.querySelectorAll('[data-add]')) {
  tile.addEventListener('click', () => {
    addMenuModal.hidden = true;
    Promise.resolve(ADD_MENU[tile.dataset.add]()).catch((error) => showError(plainError(error)));
  });
}

// ---- 2. Scan: photo, album, several slips, statement PDF ----
// (Take a photo and Several slips are wired in slips.js; these two are new.)
document.getElementById('field-receipt-photo').addEventListener('change', handleReceiptFileChange);
document.getElementById('scan-choice-photos').addEventListener('click', () => {
  document.getElementById('scan-choice-modal').hidden = true;
  openAddExpenseModal().catch((error) => showError(error.message));
  document.getElementById('field-receipt-photo').click(); // same tick as the tap, or iOS blocks the picker
});
document.getElementById('scan-choice-statement').addEventListener('click', () => {
  document.getElementById('scan-choice-modal').hidden = true;
  document.getElementById('import-statement-button').click(); // the existing statement import flow
});

// ---- 4. Split a bill: equal, scan the items, custom ----
function openSplitSheet({ amount = null, title = '' } = {}) {
  const start = (mode) => {
    openBillModal();
    setBillSplitType(mode);
    if (amount != null) document.getElementById('bill-field-total').value = amount;
    if (title) document.getElementById('bill-field-title').value = title;
  };
  openActionSheet({
    title: 'Split a bill',
    actions: [
      { icon: 'equal', title: 'Split equally', hint: 'Everyone pays the same share', run: () => start('equal') },
      { icon: 'scan-line', title: 'Scan the items', hint: 'Read the receipt, then assign items', sync: true, run: () => { start('itemized'); document.getElementById('bill-field-receipt-image').click(); } },
      { icon: 'sliders', title: 'Custom amounts', hint: 'Type what each person owes', run: () => start('custom') },
    ],
  });
}

// ---- 5. Budget row (Home Budgets to watch, Money category rows) ----
// Spent over the category's own budget period, the same figure Money shows.
function budgetSummaryHtml(category, transactions) {
  const mine = transactions.filter((t) => t.category_id === category.id && t.type === category.type);
  if (!(category.budget_amount && category.budget_period)) {
    const { startISO } = getBillingCycleRange(currentUser.billing_cycle_start_day, 0);
    const cycleSpent = mine.filter((t) => new Date(t.transaction_date) >= new Date(startISO)).reduce((sum, t) => sum + parseFloat(t.amount), 0);
    return `<p class="summary-amount">${formatBaht(cycleSpent)}</p><p class="summary-sub">${category.type === 'income' ? 'received' : 'spent'} this cycle · no budget set</p>`;
  }
  const periodStart = getPeriodStartDate(category.budget_period);
  const spent = mine.filter((t) => new Date(t.transaction_date) >= periodStart).reduce((sum, t) => sum + parseFloat(t.amount), 0);
  const budget = parseFloat(category.budget_amount);
  const period = category.budget_period === 'daily' ? 'today' : category.budget_period;
  const over = spent > budget;
  const pct = Math.round((spent / budget) * 100);
  return `<p class="summary-amount">${formatBaht(spent)} <span class="summary-sub">of ${formatBaht(budget)} ${escapeHtml(period)}</span></p>
    <p class="summary-sub${over ? ' amount-over' : ''}">${over ? `Over by ${formatBaht(spent - budget)}` : `${formatBaht(budget - spent)} left · ${pct}% used`}</p>
    <span class="bar"><span class="${budgetFillClass(spent, budget)}" style="width:${Math.min(100, pct)}%"></span></span>`;
}

function openBudgetSheet(category, transactions) {
  const hasBudget = Boolean(category.budget_amount && category.budget_period);
  openActionSheet({
    title: category.name,
    summaryHtml: budgetSummaryHtml(category, transactions),
    actions: [
      { icon: 'pencil', title: hasBudget ? 'Edit budget' : 'Set a budget', hint: 'Amount and period', run: () => openCategoryModal(category) },
      { icon: 'list', title: 'See entries', hint: `History filtered to ${category.name}`, run: () => seeCategoryEntries(category.id) },
      // "Alert me at 80%" is left out: there is no per-category alert setting yet.
    ],
  });
}

async function seeCategoryEntries(categoryId) {
  await fillCategoryFilter();
  document.getElementById('txn-filter-category').value = categoryId;
  switchTab('transactions');
}

// Home's rows come from the cycle report; the sheet needs the category row
// (budget, period) and the entries Home already loaded.
document.getElementById('home-watch-list').addEventListener('click', async (event) => {
  const row = event.target.closest('[data-budget-sheet]');
  if (!row) return;
  try {
    const { categories } = await cachedGet(`/categories/${lineUserId}`);
    const category = categories.find((c) => c.id === row.dataset.budgetSheet);
    if (category) openBudgetSheet(category, homeTxns);
    else switchTab('budgets');
  } catch (error) {
    showError(plainError(error));
  }
});

// ---- 6. Entry row (Home Recent, History) ----
// DELETE and PUT don't move account balances, so these put them back the way
// the save toast's Undo does.
async function shiftAccountBalance(accountId, delta) {
  if (!accountId || !delta) return;
  const { accounts } = await apiRequest(`/accounts/${lineUserId}`);
  const acc = accounts.find((a) => a.id === accountId);
  if (acc) await apiRequest(`/accounts/${lineUserId}/${accountId}`, { method: 'PUT', body: JSON.stringify({ balance: Number(acc.balance) + delta }) });
}
// What an entry did to its account(s): [[accountId, delta], ...]
function balanceEffects(t) {
  const amount = Number(t.amount);
  if (t.type === 'transfer') return [[t.from_account_id, -amount], [t.to_account_id, amount]];
  if (t.type === 'expense') return [[t.from_account_id, -amount]];
  if (t.type === 'income') return [[t.to_account_id, amount]];
  return [];
}
const refreshAfterEntryChange = () => {
  TAB_LOADERS[currentTab]().catch(() => {});
  if (currentTab !== 'home') loadHomeTab().catch(() => {});
};
// The fields that re-create an entry (Undo of Delete, Add again).
function entryBody(t, overrides = {}) {
  return {
    type: t.type,
    amount: Number(t.amount),
    category_id: t.type === 'transfer' ? undefined : t.category_id || undefined,
    description: t.description || undefined,
    transaction_date: t.transaction_date,
    from_account_id: t.from_account_id || undefined,
    to_account_id: t.to_account_id || undefined,
    channel: 'liff',
    ...overrides,
  };
}

function entrySummaryHtml(t) {
  const category = t.type === 'transfer' ? 'Transfer' : t.categories?.name || 'Uncategorized';
  const when = new Date(t.transaction_date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'Asia/Bangkok' });
  const meta = [category, transactionSourceLabel(t), when].filter(Boolean).join(' · ');
  return `<p class="summary-amount">${entryAmount(t)}</p><p class="summary-line">${escapeHtml(t.description || category)}</p><p class="summary-sub">${escapeHtml(meta)}</p>`;
}

function openEntrySheet(t) {
  const isTransfer = t.type === 'transfer';
  const actions = [];
  // Transfers have no entry editor (accounts can't change on an edit).
  if (!isTransfer) actions.push({ icon: 'pencil', title: 'Edit', hint: 'Amount, category, note and date', run: () => openEditEntry(t) });
  actions.push({ icon: 'repeat', title: 'Add again', hint: 'Same entry, dated today', run: () => addEntryAgain(t) });
  if (t.type === 'expense') actions.push({ icon: 'users', title: 'Split with friends', hint: 'Start a bill with this amount', run: () => openSplitSheet({ amount: Number(t.amount), title: t.description || t.categories?.name || '' }) });
  actions.push({ icon: 'trash', title: 'Delete', hint: 'You can undo this', danger: true, run: () => deleteEntry(t) });
  openActionSheet({ title: isTransfer ? 'Transfer' : t.type === 'income' ? 'Income' : 'Expense', summaryHtml: entrySummaryHtml(t), actions });
}

async function addEntryAgain(t) {
  const today = new Date(`${bangkokYmd()}T12:00:00Z`).toISOString(); // form dates: 19:00 Bangkok, same date
  const response = await apiRequest(`/transactions/${lineUserId}`, { method: 'POST', body: JSON.stringify(entryBody(t, { transaction_date: today })) });
  refreshAfterEntryChange();
  if (t.type === 'transfer') {
    const created = response.transaction;
    showToast({
      title: `Moved ${formatBaht(created.amount)} again`,
      description: transactionSourceLabel(created),
      undo: async () => {
        await apiRequest(`/transactions/${lineUserId}/${created.id}`, { method: 'DELETE' });
        for (const [id, delta] of balanceEffects(created)) await shiftAccountBalance(id, -delta);
        showToast({ title: 'Transfer removed', description: transactionSourceLabel(created) });
        refreshAfterEntryChange();
      },
    });
    return;
  }
  toastSavedEntry(response.transaction, response.budget_alert, response.event_budget_alerts || []);
}

async function deleteEntry(t) {
  await apiRequest(`/transactions/${lineUserId}/${t.id}`, { method: 'DELETE' });
  for (const [id, delta] of balanceEffects(t)) await shiftAccountBalance(id, -delta);
  refreshAfterEntryChange();
  const label = t.description || (t.type === 'transfer' ? 'Transfer' : t.categories?.name || 'Entry');
  showToast({
    title: 'Entry deleted',
    description: `${label} · ${formatBaht(t.amount)}`,
    // Re-creating it with POST moves the balances back by itself.
    undo: async () => {
      await apiRequest(`/transactions/${lineUserId}`, { method: 'POST', body: JSON.stringify(entryBody(t)) });
      showToast({ title: 'Entry restored', description: label });
      refreshAfterEntryChange();
    },
  });
}

// ---- Edit: the Add entry sheet in edit mode (PUT) ----
let editingEntry = null;
async function openEditEntry(t) {
  await openAddExpenseModal(t.type);
  editingEntry = t;
  el.fieldAmount.value = Number(t.amount);
  el.fieldDescription.value = t.description || '';
  el.fieldDate.value = bangkokYmd(new Date(t.transaction_date));
  el.fieldCategory.value = t.category_id || '';
  renderEntryCategoryChips();
  // Type, account and scanning don't apply to an edit (PUT can't move an entry between accounts).
  document.querySelector('#add-expense-modal .entry-type-seg')?.setAttribute('hidden', '');
  document.getElementById('field-account').closest('.field').hidden = true;
  document.querySelector('#add-expense-form .receipt-scan-row').hidden = true;
  document.getElementById('add-entry-save').textContent = 'Save changes';
}

// Capture on the sheet runs before app.js's submit handler on the form: an
// edit is a PUT, never a new entry.
el.addExpenseModal.addEventListener('submit', async (event) => {
  if (!editingEntry || event.target !== el.addExpenseForm) return;
  event.preventDefault();
  event.stopPropagation();
  const t = editingEntry;
  const submitButton = document.getElementById('add-entry-save');
  clearModalError(el.modalError);
  const amount = parseFloat(el.fieldAmount.value);
  if (!(amount > 0)) { setAmountError(true); el.fieldAmount.focus(); return; }
  setAmountError(false);
  if (!el.fieldCategory.value) { showModalError(el.modalError, 'Choose a category for this entry.'); return; }
  submitButton.disabled = true;
  try {
    await apiRequest(`/transactions/${lineUserId}/${t.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        amount,
        category_id: el.fieldCategory.value,
        description: el.fieldDescription.value || null,
        transaction_date: new Date(`${el.fieldDate.value}T12:00:00Z`).toISOString(),
      }),
    });
    const diff = amount - Number(t.amount);
    if (diff) for (const [id, delta] of balanceEffects({ ...t, amount: diff })) await shiftAccountBalance(id, delta);
    closeAddExpenseModal();
    refreshAfterEntryChange();
    showToast({ title: 'Entry updated', description: `${el.fieldDescription.value || t.categories?.name || 'Entry'} · ${formatBaht(amount)}` });
  } catch (error) {
    showModalError(el.modalError, plainError(error));
  } finally {
    submitButton.disabled = false;
  }
}, true);

// Leaving the sheet (save, cancel, close) ends edit mode and restores the add layout.
new MutationObserver(() => {
  if (!el.addExpenseModal.hidden || !editingEntry) return;
  editingEntry = null;
  document.querySelector('#add-expense-modal .entry-type-seg')?.removeAttribute('hidden');
}).observe(el.addExpenseModal, { attributes: true, attributeFilter: ['hidden'] });
