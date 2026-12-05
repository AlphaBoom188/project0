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
    // The current choice in a picker sheet (Tasks view, "Each day shows").
    if (action.checked) {
      button.classList.add('is-checked');
      button.setAttribute('aria-current', 'true');
      button.insertAdjacentHTML('beforeend', `<span class="row-check">${lucide('check', 18)}</span>`);
    }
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
  // The tile tap is the user gesture the mic needs, so listening starts at once.
  speak: () => openListeningSheet({ start: true }),
  slips: () => { openSlipImport(); document.getElementById('slip-files').click(); }, // same tick as the tap
  data: () => openDataSheet(),
  allocate: () => openAllocate(),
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
  // Final boards (MoneyC budget sheet): "Monthly budget · dates", "฿645 of ฿4,500",
  // then Left / To stay on track / Entries this cycle.
  const periodStart = getPeriodStartDate(category.budget_period);
  const inPeriod = mine.filter((t) => new Date(t.transaction_date) >= periodStart);
  const spent = inPeriod.reduce((sum, t) => sum + parseFloat(t.amount), 0);
  const budget = parseFloat(category.budget_amount);
  const { startISO, endISO } = getBillingCycleRange(currentUser.billing_cycle_start_day, 0);
  const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });
  const kind = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' }[category.budget_period] || 'Monthly';
  const daysLeft = Math.max(1, Math.ceil((new Date(endISO) - Date.now()) / 86400000));
  const left = budget - spent;
  const track = category.budget_period === 'daily' ? `${formatBaht(Math.max(0, left))} today` : left > 0 ? `${formatBaht(Math.floor(left / daysLeft))} a day` : 'Pause this category';
  const row = (k, v) => `<p class="bsum-row"><span>${k}</span><span>${v}</span></p>`;
  return `<p class="summary-sub bsum-cap">${kind} budget · ${day(startISO)} – ${day(new Date(endISO).getTime() - 1)}</p>
    <p class="summary-amount bsum-big">${formatBaht(spent)} of ${formatBaht(budget)}</p>
    ${row('Left', left >= 0 ? formatBaht(left) : `Over by ${formatBaht(-left)}`)}${row('To stay on track', track)}${row('Entries this cycle', String(mine.filter((t) => new Date(t.transaction_date) >= new Date(startISO)).length))}`;
}

function openBudgetSheet(category, transactions) {
  const hasBudget = Boolean(category.budget_amount && category.budget_period);
  openActionSheet({
    title: category.name,
    summaryHtml: budgetSummaryHtml(category, transactions),
    actions: [
      { icon: 'pencil', title: hasBudget ? 'Edit limit' : 'Set a budget', hint: 'Amount and period', run: () => openCategoryModal(category) },
      { icon: 'list', title: 'See entries', hint: `History filtered to ${category.name}`, run: () => seeCategoryEntries(category.id) },
      // Only with a budget: 80% of nothing means nothing.
      hasBudget && category.type !== 'income' ? { icon: 'bell', title: 'Alert me at 80%', hint: category.alert_at_80 ? 'On: a heads-up when 80% is used' : 'Off: alerts only when the budget is used up', checked: category.alert_at_80 === true, run: () => toggleAlertAt80(category) } : null,
    ].filter(Boolean),
  });
}

async function toggleAlertAt80(category) {
  const on = category.alert_at_80 !== true;
  try {
    await apiRequest(`/categories/${lineUserId}/${category.id}`, { method: 'PUT', body: JSON.stringify({ alert_at_80: on }) });
    category.alert_at_80 = on;
    showToast({ title: on ? 'Alert at 80% on' : 'Alert at 80% off', description: on ? `A heads-up when ${category.name} reaches 80% of its budget.` : `${category.name} alerts only when the budget is used up.` });
  } catch (error) {
    showToast({ title: 'Couldn’t change the alert', description: /^\[503\]/.test(error.message) ? 'This needs a server update first.' : plainError(error), kind: 'warn' });
  }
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
    const put = await apiRequest(`/transactions/${lineUserId}/${t.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        amount,
        category_id: el.fieldCategory.value,
        description: el.fieldDescription.value || null,
        transaction_date: new Date(`${el.fieldDate.value}T12:00:00Z`).toISOString(),
      }),
    });
    // The server corrects balances on an edit (balances_adjusted); an older server didn't.
    const diff = amount - Number(t.amount);
    if (diff && !put.balances_adjusted) for (const [id, delta] of balanceEffects({ ...t, amount: diff })) await shiftAccountBalance(id, delta);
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

// ---- 3. Speak: the Listening sheet ----
// Records like the Add sheet's mic (VOICE_TYPES, VOICE_MAX_MS, same
// /voice/:u/transcribe then parse-text), but in its own sheet: what was heard, the parsed
// line, then Save (one tap) or Edit details (the Add sheet, filled in).
// States: idle (waiting for a tap: a deep link can't start the mic),
// listening, working, result, retry (no amount / error / too short).
const listenEl = {
  modal: document.getElementById('listen-modal'),
  sheet: document.querySelector('#listen-modal .listen-sheet'),
  title: document.getElementById('listen-title'),
  mic: document.getElementById('listen-mic'),
  timer: document.getElementById('listen-timer'),
  status: document.getElementById('listen-status'),
  result: document.getElementById('listen-result'),
  primary: document.getElementById('listen-primary'),
};
let listenRec = null; // { recorder, stream, chunks, startedAt, timer, cancelled }
let listenStarting = false;
let listenSeq = 0; // a parse that returns after Cancel / a new recording is ignored
let listenParsed = null; // { transcript, amount, description, category_id, category_name }

const LISTEN_COPY = {
  idle: ['Speak', 'Start'],
  listening: ['Listening', 'Done'],
  working: ['Listening', 'Working…'],
  result: ['Check and save', 'Save'],
  retry: ['Speak', 'Try again'],
};
function setListenState(state, statusText, statusKind) {
  listenEl.sheet.dataset.listen = state;
  const [title, primary] = LISTEN_COPY[state];
  listenEl.title.textContent = title;
  listenEl.primary.textContent = primary;
  listenEl.primary.disabled = state === 'working';
  listenEl.mic.hidden = state === 'result';
  listenEl.timer.hidden = state !== 'listening';
  listenEl.mic.setAttribute('aria-pressed', String(state === 'listening'));
  listenEl.mic.setAttribute('aria-label', state === 'listening' ? 'Stop listening' : 'Start listening');
  listenEl.mic.disabled = state === 'working';
  listenEl.result.hidden = state !== 'result';
  document.getElementById('listen-type').hidden = state !== 'retry';
  if (statusKind) setAiStatus(listenEl.status, statusKind, statusText);
  else {
    clearInterval(aiStatusTimers.get(listenEl.status));
    listenEl.status.textContent = statusText || '';
    listenEl.status.removeAttribute('data-state');
    listenEl.status.classList.remove('scan-error');
    listenEl.status.setAttribute('role', 'status');
    listenEl.status.hidden = !statusText;
  }
}

// start: true when the tap that opened the sheet can also start the mic.
function openListeningSheet({ start = false } = {}) {
  if (!voiceSupported()) { openAddExpenseModal('expense').catch((error) => showError(plainError(error))); return; } // typed entry instead of a dead end
  listenParsed = null;
  listenEl.timer.textContent = '0:00';
  setListenState('idle', 'Tap the mic and say what you spent, like "กาแฟ 60 บาท".');
  listenEl.modal.hidden = false;
  if (start) startListening();
}

async function startListening() {
  if (listenRec || listenStarting) return;
  listenStarting = true;
  listenSeq += 1;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    listenStarting = false;
    const blocked = error && (error.name === 'NotAllowedError' || error.name === 'SecurityError');
    setListenState('retry', blocked ? 'Microphone access is blocked. Allow it for LINE in your phone\'s settings, then try again.' : `Couldn't start the microphone (${error && error.message ? error.message : 'unknown error'}).`, 'error');
    return;
  }
  listenStarting = false;
  if (listenEl.modal.hidden) { stream.getTracks().forEach((t) => t.stop()); return; } // closed during the permission prompt
  const mimeType = VOICE_TYPES.find((t) => window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(t));
  const recorder = new window.MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const rec = { recorder, stream, chunks: [], startedAt: Date.now(), timer: null, cancelled: false };
  listenRec = rec;
  recorder.ondataavailable = (e) => { if (e.data && e.data.size) rec.chunks.push(e.data); };
  recorder.onstop = () => finishListening(rec, recorder.mimeType || mimeType || 'audio/mp4');
  recorder.start();
  listenEl.timer.textContent = '0:00';
  setListenState('listening', 'Say the item and the price, then tap Done.');
  rec.timer = setInterval(() => {
    const elapsed = Date.now() - rec.startedAt;
    if (elapsed >= VOICE_MAX_MS) recorder.stop();
    else listenEl.timer.textContent = `0:${String(Math.floor(elapsed / 1000)).padStart(2, '0')}`;
  }, 250);
}

function stopListening(cancel = false) {
  if (!listenRec) return;
  listenRec.cancelled = cancel;
  if (listenRec.recorder.state !== 'inactive') listenRec.recorder.stop();
}

async function finishListening(rec, mimeType) {
  clearInterval(rec.timer);
  rec.stream.getTracks().forEach((t) => t.stop());
  if (listenRec === rec) listenRec = null;
  if (rec.cancelled || listenEl.modal.hidden) return; // nobody is waiting: never upload
  const blob = new Blob(rec.chunks, { type: mimeType });
  if (Date.now() - rec.startedAt < 600 || blob.size < 500) {
    setListenState('retry', 'That was too short. Hold on a moment longer and try again.', 'error');
    return;
  }
  const seq = ++listenSeq;
  setListenState('working', 'Working it out…', 'working');
  try {
    const { base64 } = await blobToBase64AndHash(blob);
    const result = await transcribeAndParse(base64, mimeType, (heard) => {
      if (seq === listenSeq && !listenEl.modal.hidden) setListenState('working', `Heard: "${heard}"`, 'working');
    });
    if (seq !== listenSeq || listenEl.modal.hidden) return;
    const e = result.expense;
    if (!e.is_expense || !(Number(e.amount) > 0)) {
      setListenState('retry', `Heard: "${result.transcript}". No amount found. Try again, or type it instead.`, 'error');
      return;
    }
    listenParsed = { transcript: result.transcript, amount: Number(e.amount), description: e.description || '', category_id: e.category_id || null, category_name: e.category_name || '' };
    document.getElementById('listen-heard').textContent = `"${result.transcript}"`;
    document.getElementById('listen-desc').textContent = listenParsed.description || 'Expense';
    document.getElementById('listen-cat').textContent = listenParsed.category_name || 'Category: Auto';
    document.getElementById('listen-amount').textContent = formatBaht(listenParsed.amount);
    document.getElementById('listen-cat-tile').innerHTML = categoryTile(listenParsed.category_name || 'Others');
    setListenState('result', 'Nothing is saved until you tap Save.');
  } catch (error) {
    if (seq !== listenSeq || listenEl.modal.hidden) return;
    setListenState('retry', plainError(error), 'error');
  }
}

async function saveListened() {
  const p = listenParsed;
  if (!p) return;
  listenEl.primary.disabled = true;
  try {
    const response = await apiRequest(`/transactions/${lineUserId}`, {
      method: 'POST',
      body: JSON.stringify({
        category_id: p.category_id || undefined, // none: the backend picks one from the description
        amount: p.amount,
        type: 'expense',
        description: p.description || undefined,
        transaction_date: new Date(`${bangkokYmd()}T12:00:00Z`).toISOString(),
        channel: 'liff',
      }),
    });
    closeListeningSheet();
    TAB_LOADERS[currentTab]().catch(() => {});
    if (currentTab !== 'home') loadHomeTab().catch(() => {});
    toastSavedEntry(response.transaction, response.budget_alert, response.event_budget_alerts || []);
  } catch (error) {
    setAiStatus(listenEl.status, 'error', plainError(error));
    listenEl.primary.disabled = false;
  }
}

// Edit details: the Add sheet with the same fields filled and tagged AI.
async function editListened() {
  const p = listenParsed;
  closeListeningSheet();
  await openAddExpenseModal('expense');
  el.fieldAmount.value = p.amount;
  if (p.description) el.fieldDescription.value = p.description;
  if (p.category_id) el.fieldCategory.value = p.category_id;
  markAiFilled([el.fieldAmount, p.description && el.fieldDescription, p.category_id && el.fieldCategory].filter(Boolean));
  renderEntryCategoryChips();
  setScanStatus(`Heard: "${p.transcript}". Review the details below before saving.`, 'done');
}

function closeListeningSheet() {
  listenSeq += 1;
  stopListening(true);
  listenEl.modal.hidden = true;
}

listenEl.mic.addEventListener('click', () => {
  if (listenRec) stopListening();
  else startListening();
});
listenEl.primary.addEventListener('click', () => {
  const state = listenEl.sheet.dataset.listen;
  if (state === 'listening') stopListening();
  else if (state === 'result') saveListened();
  else if (state === 'idle' || state === 'retry') startListening();
});
document.getElementById('listen-cancel').addEventListener('click', closeListeningSheet);
document.getElementById('listen-type').addEventListener('click', () => { closeListeningSheet(); openAddExpenseModal('expense').catch((error) => showError(plainError(error))); });
document.getElementById('listen-edit').addEventListener('click', () => editListened().catch((error) => showError(plainError(error))));

// ---- Bot language (Account > Preferences): English / ไทย / Match my messages ----
const BOT_LANG_LABELS = { en: 'English', th: 'ไทย', auto: 'Match my messages' };
function botLangValue() { return BOT_LANG_LABELS[currentUser && currentUser.reply_language] || BOT_LANG_LABELS.auto; }
function showBotLangValue() {
  const val = document.getElementById('more-botlang-val');
  if (val) val.textContent = currentUser ? botLangValue() : '';
}
async function chooseBotLanguage(value) {
  try {
    const response = await apiRequest(`/users/${lineUserId}/preferences`, { method: 'PATCH', body: JSON.stringify({ bot_language: value }) });
    if (currentUser) currentUser.reply_language = (response.user && response.user.reply_language) || value;
    showBotLangValue();
    showToast({ title: 'Bot language', description: BOT_LANG_LABELS[value] });
  } catch (error) {
    showError(plainError(error)); // before migration 038 this is the server's message
  }
}
function openBotLanguageSheet() {
  const current = (currentUser && currentUser.reply_language) || 'auto';
  const hints = { en: 'Muek always answers in English', th: 'Muek always answers in Thai', auto: 'Muek answers in the language you write in' };
  openActionSheet({
    title: 'Bot language',
    actions: ['en', 'th', 'auto'].map((v) => ({ icon: 'sliders', title: BOT_LANG_LABELS[v], hint: hints[v], checked: v === current, run: () => chooseBotLanguage(v) })),
  });
}
document.getElementById('more-botlang')?.addEventListener('click', () => { ensureCurrentUser().then(openBotLanguageSheet).catch((e) => showError(plainError(e))); });
ensureCurrentUser().then(showBotLangValue).catch(() => {});
