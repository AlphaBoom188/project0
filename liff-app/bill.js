// Public Pay page (bill.html). ?id=<bill> lists names with paid or unpaid;
// ?id=<bill>&p=<participant> shows only that payer's share with the
// creator's PromptPay QR. The API returns only the last 4 digits of the
// PromptPay id plus the QR payload, never anyone else's amount.
const API_BASE = '/api';
// The QR card, Save QR and Copy come from paykit.js (shared with the app).

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const billId = params.get('id');
const participantId = params.get('p');
let current = null;

function formatBaht(amount) {
  const n = Number(amount) || 0;
  return `฿${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

function showError(message) {
  $('pay-loading').hidden = true;
  $('pay-error').textContent = message;
  $('pay-error').hidden = false;
}

let toastTimer = null;
function toast(text) {
  const t = $('pay-toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, { headers: { 'Content-Type': 'application/json' }, ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`[${response.status}] ${body.error || response.statusText || 'Request failed'}`);
  return body;
}

function plainError(error) {
  const m = String(error.message || '');
  if (m.startsWith('[404]')) return "This bill link doesn't work any more. Ask for a new one.";
  if (m.startsWith('[400]')) return "This link isn't complete. Ask for a new one.";
  return "Couldn't load the bill. Check your connection and try again.";
}

function renderPaidState(isPaid) {
  $('pay-status').hidden = !isPaid;
  $('pay-done').disabled = isPaid;
  $('pay-done').textContent = isPaid ? 'Paid' : "I've paid";
  $('pay-undo').hidden = !isPaid;
}

function renderPay(bill) {
  current = bill;
  const creator = bill.creator_display_name || 'the bill owner';
  document.title = `Pay ${creator} · Muek`;
  $('pay-title').textContent = `Pay ${creator}`;
  $('pay-bill').textContent = bill.title;
  $('pay-amount').textContent = formatBaht(bill.participant.amount_owed);
  const meta = [];
  if (bill.due_date) meta.push(`By ${bill.due_date}`);
  $('pay-meta').textContent = meta.join(' · ');
  $('pay-meta').hidden = meta.length === 0;

  const p = bill.pay_to || {};
  const hasBank = !!p.bank_account_no;
  const hasPp = !!bill.qr_payload;
  $('pay-kit').hidden = !(hasPp || hasBank);
  $('pay-no-pp').hidden = hasPp || hasBank;
  if (hasPp || hasBank) {
    PayKit.mount($('pay-kit'), {
      payload: bill.qr_payload, amount: bill.participant.amount_owed, payee: creator, promptpayId: p.promptpay_id,
      bank: hasBank ? { name: p.bank_name, accountName: p.bank_account_name, number: p.bank_account_no } : null,
      full: true, toast,
    });
  } else if (bill.participant.is_paid || bill.status === 'settled') {
    // Paid or settled: the link no longer carries the numbers (last 4 only).
    $('pay-no-pp').textContent = `Paid. ${creator}'s payment details are hidden now${bill.promptpay_last4 ? ` (PromptPay ••${bill.promptpay_last4})` : ''}.`;
  } else {
    $('pay-no-pp').textContent = `${creator} hasn't added PromptPay or bank details yet. Pay the way you usually do, then tap I've paid.`;
  }

  renderPaidState(bill.participant.is_paid);
  $('pay-footer').hidden = false;
  $('pay-view').hidden = false;
}

function renderList(bill) {
  document.title = `${bill.title} · Muek`;
  $('list-title').textContent = bill.title;
  const paid = bill.participants.filter((p) => p.is_paid).length;
  const from = bill.creator_display_name ? `From ${bill.creator_display_name} · ` : '';
  $('list-meta').textContent = `${from}${paid} of ${bill.participants.length} paid`;
  const list = $('list-people');
  list.innerHTML = '';
  for (const p of bill.participants) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pay-person';
    const name = document.createElement('span');
    name.className = 'pay-person-name';
    name.textContent = p.display_name;
    const state = document.createElement('span');
    state.className = `pay-person-state${p.is_paid ? ' paid' : ''}`;
    state.textContent = p.is_paid ? 'Paid' : 'Unpaid';
    btn.append(name, state);
    btn.addEventListener('click', () => {
      location.search = `?id=${encodeURIComponent(bill.id)}&p=${encodeURIComponent(p.id)}`;
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
  $('list-view').hidden = false;
}

async function setPaid(isPaid) {
  if (!current) return;
  $('pay-done').disabled = true;
  try {
    const res = await apiRequest(`/bills/public/${current.id}/participants/${current.participant.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_paid: isPaid }),
    });
    current.participant.is_paid = res.participant.is_paid;
    // Reload the share: paid hides the numbers, Undo brings them back.
    const fresh = await apiRequest(`/bills/public/${encodeURIComponent(current.id)}?p=${encodeURIComponent(current.participant.id)}`).catch(() => null);
    if (fresh && fresh.bill) renderPay(fresh.bill);
    renderPaidState(current.participant.is_paid);
    toast(isPaid ? `Marked paid. ${current.creator_display_name || 'The owner'} will see it.` : 'Marked not paid');
  } catch {
    renderPaidState(current.participant.is_paid);
    toast("Couldn't save. Try again.");
  }
}

$('pay-done').addEventListener('click', () => setPaid(true));
$('pay-undo').addEventListener('click', () => setPaid(false));

async function init() {
  if (!billId) {
    showError('No bill link provided.');
    return;
  }
  try {
    const query = participantId ? `?p=${encodeURIComponent(participantId)}` : '';
    const { bill } = await apiRequest(`/bills/public/${encodeURIComponent(billId)}${query}`);
    $('pay-loading').hidden = true;
    if (participantId) renderPay(bill);
    else renderList(bill);
  } catch (error) {
    showError(plainError(error));
  }
}

init();
