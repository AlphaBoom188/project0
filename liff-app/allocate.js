// Allocate (MUEK_REDESIGN_HANDOFF.md 2.5; backend controllers/allocationController.js):
// split money from one account to accounts and savings goals in one go,
// saved as ONE record (History shows one row; Undo reverses every transfer).
// Opened from Financial's + menu ("Allocate"). Loaded after home.js.
//   From: account chips. Amount to split, with "All of ฿x" quick fill.
//   Saved splits as chips (and "Save this split").
//   Destinations: other accounts and savings goals; ฿ Amount | % Share
//   (switching converts the values); tap a row's balance to put the rest there.
//   Sticky footer: "฿x of ฿y allocated", bar, "฿z stays in KBank" or a red
//   error (over the amount / over the balance); "Move ฿x to n places".

const alloc = { accounts: [], goals: [], templates: [], from: null, mode: 'amount', values: new Map(), built: false };

function buildAllocateSheet() {
  if (alloc.built) return;
  alloc.built = true;
  const wrap = document.createElement('div');
  wrap.innerHTML = `<div id="allocate-modal" class="modal modal-full" hidden>
    <div class="modal-content allocate-sheet">
      <h2 class="sheet-title">Allocate</h2>
      <p class="group-hint">Split money from one account to several places. It's saved as one entry you can undo.</p>
      <h3 class="sheet-section">From</h3>
      <div class="chip-row" id="alloc-from"></div>
      <label class="field">Amount to split
        <input type="number" inputmode="decimal" id="alloc-total" min="0" step="0.01" placeholder="0" />
      </label>
      <div class="chip-row" id="alloc-fills"></div>
      <div class="chip-row" id="alloc-templates"></div>
      <div class="seg" role="tablist" aria-label="Split by">
        <button type="button" role="tab" data-alloc-mode="amount" aria-selected="true">฿ Amount</button>
        <button type="button" role="tab" data-alloc-mode="percent" aria-selected="false">% Share</button>
      </div>
      <ul class="card card-flush sheet-card row-list" id="alloc-rows"></ul>
      <p class="modal-error" id="alloc-error" hidden></p>
      <div class="alloc-foot">
        <p class="alloc-sum" id="alloc-sum"></p>
        <span class="bar"><span id="alloc-bar"></span></span>
        <p class="alloc-stays" id="alloc-stays"></p>
        <button type="button" class="btn btn-lg" id="alloc-move" disabled>Move</button>
        <div class="modal-actions">
          <button type="button" class="secondary-button" id="alloc-cancel">Cancel</button>
          <button type="button" class="secondary-button" id="alloc-save-template">Save this split</button>
        </div>
      </div>
    </div>
  </div>`;
  document.body.appendChild(wrap.firstElementChild);
  if (typeof addSheetCloseButtons === 'function') addSheetCloseButtons();
  document.getElementById('alloc-cancel').addEventListener('click', () => { document.getElementById('allocate-modal').hidden = true; });
  document.getElementById('alloc-total').addEventListener('input', renderAllocFoot);
  for (const b of document.querySelectorAll('[data-alloc-mode]')) b.addEventListener('click', () => setAllocMode(b.dataset.allocMode));
  document.getElementById('alloc-move').addEventListener('click', moveAllocation);
  document.getElementById('alloc-save-template').addEventListener('click', saveAllocTemplate);
}

const allocTotal = () => Math.round((Number(document.getElementById('alloc-total').value) || 0) * 100) / 100;
const fromAccount = () => alloc.accounts.find((a) => a.id === alloc.from);
// Each destination's amount in baht, whatever the mode.
function allocAmounts() {
  const total = allocTotal();
  const out = new Map();
  for (const [key, v] of alloc.values) {
    const n = Number(v) || 0;
    out.set(key, Math.round((alloc.mode === 'percent' ? (total * n) / 100 : n) * 100) / 100);
  }
  return out;
}

async function openAllocate({ fromId = null, amount = null } = {}) {
  buildAllocateSheet();
  const modal = document.getElementById('allocate-modal');
  modal.hidden = false;
  const err = document.getElementById('alloc-error');
  err.hidden = true;
  try {
    const [acc, goals, tpl] = await Promise.all([
      cachedGet(`/accounts/${lineUserId}`),
      cachedGet(`/goals/${lineUserId}`).catch(() => ({ goals: [] })),
      apiRequest(`/allocations/${lineUserId}/templates`).catch((e) => (/\[503\]/.test(e.message) ? { unavailable: true } : { templates: [] })),
    ]);
    if (tpl.unavailable) {
      err.textContent = 'Allocate needs a database update first (migration 028). Ask the person who runs Muek.';
      err.hidden = false;
      document.getElementById('alloc-move').disabled = true;
      return;
    }
    alloc.accounts = acc.accounts || [];
    alloc.goals = (goals.goals || []).filter((g) => !g.achieved_at);
    alloc.templates = tpl.templates || [];
  } catch (error) {
    err.textContent = plainError(error);
    err.hidden = false;
    return;
  }
  const banks = alloc.accounts.filter((a) => a.account_type !== 'credit_card');
  alloc.from = fromId || (banks.sort((a, b) => Number(b.balance) - Number(a.balance))[0] || {}).id || null;
  alloc.values = new Map();
  alloc.mode = 'amount';
  document.getElementById('alloc-total').value = amount || '';
  renderAllocate();
}

function setAllocMode(mode) {
  if (mode === alloc.mode) return;
  const total = allocTotal();
  const amounts = allocAmounts();
  alloc.mode = mode;
  for (const [key, v] of amounts) alloc.values.set(key, mode === 'percent' ? (total ? Math.round((v / total) * 1000) / 10 : 0) : v);
  renderAllocate();
}

function renderAllocate() {
  for (const b of document.querySelectorAll('[data-alloc-mode]')) b.setAttribute('aria-selected', String(b.dataset.allocMode === alloc.mode));
  const from = document.getElementById('alloc-from');
  from.innerHTML = alloc.accounts.filter((a) => a.account_type !== 'credit_card').map((a) => `<button type="button" class="chip" data-alloc-from="${a.id}" aria-pressed="${a.id === alloc.from}">${escapeHtml(a.account_name)} · ${formatBaht(a.balance)}</button>`).join('') || '<p class="group-hint">Add a bank or cash account first.</p>';
  from.querySelectorAll('[data-alloc-from]').forEach((b) => b.addEventListener('click', () => { alloc.from = b.dataset.allocFrom; alloc.values.delete(`account:${alloc.from}`); renderAllocate(); }));
  const acct = fromAccount();
  document.getElementById('alloc-fills').innerHTML = acct ? `<button type="button" class="chip" id="alloc-all">All of ${formatBaht(acct.balance)}</button>` : '';
  document.getElementById('alloc-all')?.addEventListener('click', () => { document.getElementById('alloc-total').value = Number(acct.balance); renderAllocFoot(); });
  document.getElementById('alloc-templates').innerHTML = alloc.templates.map((t) => `<button type="button" class="chip" data-alloc-template="${t.id}">${escapeHtml(t.name)}</button>`).join('');
  document.querySelectorAll('[data-alloc-template]').forEach((b) => b.addEventListener('click', () => {
    const t = alloc.templates.find((x) => x.id === b.dataset.allocTemplate);
    alloc.mode = t.mode;
    alloc.values = new Map(t.rows.map((r) => [`${r.kind}:${r.id}`, r.value]));
    renderAllocate();
  }));
  const dests = [
    ...alloc.accounts.filter((a) => a.id !== alloc.from).map((a) => ({ key: `account:${a.id}`, kind: 'account', id: a.id, title: a.account_name, meta: a.account_type === 'credit_card' ? `Card · owes ${formatBaht(Math.abs(Number(a.balance)))}` : `Balance ${formatBaht(a.balance)}` })),
    ...alloc.goals.map((g) => ({ key: `goal:${g.id}`, kind: 'goal', id: g.id, title: g.name, meta: `Goal · ${formatBaht(g.saved_amount ?? g.saved ?? 0)} of ${formatBaht(g.target_amount)}` })),
  ];
  alloc.dests = dests;
  const rows = document.getElementById('alloc-rows');
  rows.innerHTML = dests.map((d) => `<li class="row alloc-row"><button type="button" class="row-main alloc-rest" data-alloc-rest="${d.key}" aria-label="Put the rest in ${escapeHtml(d.title)}"><span class="row-title">${escapeHtml(d.title)}</span><span class="row-meta">${escapeHtml(d.meta)}</span></button>
    <label class="alloc-input"><span class="sr-only">${alloc.mode === 'percent' ? 'Share for' : 'Amount for'} ${escapeHtml(d.title)}</span><span aria-hidden="true">${alloc.mode === 'percent' ? '%' : '฿'}</span><input type="number" inputmode="decimal" min="0" step="0.01" data-alloc-key="${d.key}" value="${alloc.values.has(d.key) ? escapeHtml(String(alloc.values.get(d.key))) : ''}" placeholder="0" /></label></li>`).join('') || '<li class="row"><span class="row-meta">Add another account or a savings goal to move money to.</span></li>';
  rows.querySelectorAll('[data-alloc-key]').forEach((input) => input.addEventListener('input', () => {
    if (input.value === '') alloc.values.delete(input.dataset.allocKey); else alloc.values.set(input.dataset.allocKey, input.value);
    renderAllocFoot();
  }));
  rows.querySelectorAll('[data-alloc-rest]').forEach((b) => b.addEventListener('click', () => {
    const total = allocTotal();
    const amounts = allocAmounts();
    const others = [...amounts].filter(([k]) => k !== b.dataset.allocRest).reduce((s, [, v]) => s + v, 0);
    const rest = Math.max(0, Math.round((total - others) * 100) / 100);
    alloc.values.set(b.dataset.allocRest, alloc.mode === 'percent' ? (total ? Math.round((rest / total) * 1000) / 10 : 0) : rest);
    renderAllocate();
  }));
  renderAllocFoot();
}

function renderAllocFoot() {
  const total = allocTotal();
  const amounts = allocAmounts();
  const used = Math.round([...amounts.values()].reduce((s, v) => s + v, 0) * 100) / 100;
  const places = [...amounts.values()].filter((v) => v > 0).length;
  const acct = fromAccount();
  document.getElementById('alloc-sum').textContent = `${formatBaht(used)} of ${formatBaht(total)} allocated`;
  document.getElementById('alloc-bar').style.width = `${total ? Math.min(100, (used / total) * 100) : 0}%`;
  const stays = document.getElementById('alloc-stays');
  let error = '';
  if (used > total) error = `${formatBaht(used - total)} more than the amount to split`;
  else if (acct && acct.account_type !== 'credit_card' && used > Number(acct.balance)) error = `${acct.account_name} only has ${formatBaht(acct.balance)}`;
  stays.textContent = error || (acct ? `${formatBaht(Math.max(0, total - used))} stays in ${acct.account_name}` : '');
  stays.classList.toggle('amount-over', Boolean(error));
  const move = document.getElementById('alloc-move');
  move.textContent = places ? `Move ${formatBaht(used)} to ${places} place${places === 1 ? '' : 's'}` : 'Move';
  move.disabled = Boolean(error) || !places || !acct || !(total > 0);
}

async function moveAllocation() {
  const move = document.getElementById('alloc-move');
  move.disabled = true;
  const err = document.getElementById('alloc-error');
  err.hidden = true;
  const parts = [...allocAmounts()].filter(([, v]) => v > 0).map(([key, amount]) => { const [kind, id] = key.split(':'); return { kind, id, amount }; });
  try {
    const r = await apiRequest(`/allocations/${lineUserId}`, { method: 'POST', body: JSON.stringify({ from_account_id: alloc.from, total: allocTotal(), mode: alloc.mode, parts }) });
    document.getElementById('allocate-modal').hidden = true;
    TAB_LOADERS[currentTab]().catch(() => {});
    const id = r.allocation.id;
    showToast({ title: `Moved ${formatBaht(parts.reduce((s, p) => s + p.amount, 0))} to ${parts.length} place${parts.length === 1 ? '' : 's'}`, description: r.stays > 0 ? `${formatBaht(r.stays)} stays in ${fromAccount()?.account_name || 'the account'}` : '', undo: async () => {
      await apiRequest(`/allocations/${lineUserId}/${id}`, { method: 'DELETE' });
      showToast({ title: 'Allocation undone' });
      TAB_LOADERS[currentTab]().catch(() => {});
    } });
  } catch (error) {
    err.textContent = plainError(error);
    err.hidden = false;
    move.disabled = false;
  }
}

async function saveAllocTemplate() {
  const rows = [...alloc.values].filter(([, v]) => Number(v) > 0).map(([key, value]) => { const [kind, id] = key.split(':'); return { kind, id, value: Number(value) }; });
  if (!rows.length) return;
  const name = alloc.templates.some((t) => t.name === 'My split') ? `My split ${alloc.templates.length + 1}` : 'My split';
  try {
    const r = await apiRequest(`/allocations/${lineUserId}/templates`, { method: 'POST', body: JSON.stringify({ name, mode: alloc.mode, rows }) });
    alloc.templates.push(r.template);
    renderAllocate();
    showToast({ title: `Saved as “${name}”` });
  } catch (error) {
    showError(plainError(error));
  }
}

// ---- History: one row per allocation ----
// The transfers of one allocation (allocation_id) show as a single
// "Allocated · KBank → 3 places" row; its sheet lists the parts and offers
// "Undo this allocation".
const baseRenderTransactionList = renderTransactionList;
// eslint-disable-next-line no-func-assign
renderTransactionList = function renderTransactionListGrouped(target, emptyStateEl, transactions, opts) {
  const groups = new Map();
  const out = [];
  for (const t of transactions || []) {
    if (!t.allocation_id) { out.push(t); continue; }
    let g = groups.get(t.allocation_id);
    if (!g) {
      g = { ...t, id: t.allocation_id, _allocation: t.allocation_id, _parts: [], amount: 0 };
      groups.set(t.allocation_id, g);
      out.push(g);
    }
    g._parts.push(t);
    g.amount = Math.round((Number(g.amount) + Number(t.amount)) * 100) / 100;
  }
  for (const g of groups.values()) {
    const from = g.from_account?.account_name || 'an account';
    g.description = `Allocated · ${from} → ${g._parts.length} place${g._parts.length === 1 ? '' : 's'}`;
  }
  return baseRenderTransactionList(target, emptyStateEl, out, opts);
};

const baseOpenEntrySheet = openEntrySheet;
// eslint-disable-next-line no-func-assign
openEntrySheet = function openEntrySheetWithAllocations(t) {
  if (!t || !t._allocation) return baseOpenEntrySheet(t);
  const parts = t._parts.map((p) => `<p class="summary-sub">${escapeHtml(p.to_account?.account_name || (p.description || '').replace(/^Allocated · [^→]+→\s*/, ''))} · ${formatBaht(p.amount)}</p>`).join('');
  openActionSheet({
    title: 'Allocation',
    summaryHtml: `<p class="summary-amount">${formatBaht(t.amount)}</p><p class="summary-line">${escapeHtml(t.description)}</p>${parts}`,
    actions: [{ icon: 'rotate-ccw', title: 'Undo this allocation', hint: 'Moves every part back and fixes the balances', danger: true, run: async () => {
      await apiRequest(`/allocations/${lineUserId}/${t._allocation}`, { method: 'DELETE' });
      showToast({ title: 'Allocation undone', description: `${formatBaht(t.amount)} back in ${t.from_account?.account_name || 'the account'}` });
      TAB_LOADERS[currentTab]().catch(() => {});
    } }],
  });
};

// ---- History: the salary card ----
// After an income that looks like a salary (last 7 days): "Salary ฿x came in
// · Split it across accounts and goals · Allocate · ×". Dismissed per entry.
const SALARY_RE = /salary|เงินเดือน|payroll|wage|ค่าจ้าง/i;
function renderSalaryCard(txns) {
  let card = document.getElementById('salary-card');
  const since = Date.now() - 7 * 86400000;
  let dismissed = [];
  try { dismissed = JSON.parse(localStorage.getItem('salaryDismissed') || '[]'); } catch { /* private mode */ }
  const pay = (txns || []).find((t) => t.type === 'income' && new Date(t.transaction_date).getTime() >= since && (SALARY_RE.test(t.description || '') || SALARY_RE.test(t.categories?.name || '')) && !dismissed.includes(t.id));
  if (!pay) { if (card) card.hidden = true; return; }
  if (!card) {
    card = document.createElement('section');
    card.id = 'salary-card';
    card.className = 'card salary-card';
    const list = document.getElementById('txn-full-list');
    list.parentElement.insertBefore(card, document.getElementById('txn-type-chips') || list); // final boards: under the balance, above the type chips
  }
  card.hidden = false;
  card.innerHTML = `<div class="salary-main"><p class="salary-title">Salary ${formatBaht(pay.amount)} came in</p><p class="row-meta">Split it across accounts and goals</p></div>
    <button type="button" class="btn btn-sm" id="salary-allocate">Allocate</button>
    <button type="button" class="icon-button" id="salary-dismiss" aria-label="Dismiss">${lucide('x', 18)}</button>`;
  document.getElementById('salary-allocate').addEventListener('click', () => openAllocate({ fromId: pay.to_account_id || null, amount: Number(pay.amount) }));
  document.getElementById('salary-dismiss').addEventListener('click', () => {
    try { localStorage.setItem('salaryDismissed', JSON.stringify([...dismissed, pay.id].slice(-20))); } catch { /* private mode */ }
    card.hidden = true;
  });
}
const baseTxnLoader = TAB_LOADERS.transactions;
TAB_LOADERS.transactions = async (...args) => {
  const out = await baseTxnLoader(...args);
  cachedGet(`/transactions/${lineUserId}?type=income&limit=20`).then((r) => renderSalaryCard(r.transactions)).catch(() => {});
  return out;
};
