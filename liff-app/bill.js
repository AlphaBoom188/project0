// Public Pay page (bill.html). ?id=<bill> lists names with paid or unpaid;
// ?id=<bill>&p=<participant> shows only that payer's share with the
// creator's PromptPay QR. The API returns only the last 4 digits of the
// PromptPay id plus the QR payload, never anyone else's amount.
const API_BASE = '/api';
// qrcode-generator (cdnjs), as in the app; without it the page still works.
const QR_URL = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const billId = params.get('id');
const participantId = params.get('p');
let current = null;
let qr = null;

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

let qrPromise = null;
function loadQrLib() {
  if (window.qrcode) return Promise.resolve(window.qrcode);
  qrPromise ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = QR_URL;
    script.onload = () => (window.qrcode ? resolve(window.qrcode) : reject(new Error('QR library missing')));
    script.onerror = () => { qrPromise = null; reject(new Error('QR unavailable')); };
    document.head.appendChild(script);
  });
  return qrPromise;
}

async function renderQr(payload) {
  const box = $('pay-qr');
  box.dataset.payload = payload;
  try {
    const qrcode = await loadQrLib();
    qr = qrcode(0, 'M');
    qr.addData(payload);
    qr.make();
    box.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  } catch {
    qr = null;
    box.innerHTML = '<p>QR unavailable. Copy the number and pay in your bank app.</p>';
    $('pay-save').hidden = true;
  }
}

// The PromptPay target inside the payload (EMVCo tag 29: 01 phone as 0066...,
// 02 national id, 03 e-wallet), for "Copy number".
function promptPayNumber(payload) {
  let i = 0;
  while (i + 4 <= payload.length) {
    const tag = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    const value = payload.slice(i + 4, i + 4 + len);
    if (tag === '29') {
      let j = 0;
      while (j + 4 <= value.length) {
        const sub = value.slice(j, j + 2);
        const subLen = Number(value.slice(j + 2, j + 4));
        const v = value.slice(j + 4, j + 4 + subLen);
        if (sub === '01') return `0${v.slice(4)}`;
        if (sub === '02' || sub === '03') return v;
        j += 4 + subLen;
      }
    }
    i += 4 + len;
  }
  return null;
}

function saveQrPng() {
  if (!qr) return;
  const count = qr.getModuleCount();
  const cell = 12;
  const margin = 4 * cell;
  const size = count * cell + margin * 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000000';
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (qr.isDark(r, c)) ctx.fillRect(margin + c * cell, margin + r * cell, cell, cell);
    }
  }
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = 'promptpay-qr.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
  toast('QR saved');
}

async function copyNumber() {
  const number = current && current.qr_payload ? promptPayNumber(current.qr_payload) : null;
  if (!number) return;
  try {
    await navigator.clipboard.writeText(number);
    toast('Number copied');
  } catch {
    toast("Couldn't copy. Scan the QR instead.");
  }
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
  if (bill.promptpay_last4) meta.push(`PromptPay ••${bill.promptpay_last4}`);
  $('pay-meta').textContent = meta.join(' · ');
  $('pay-meta').hidden = meta.length === 0;

  const hasPp = !!bill.qr_payload;
  $('pay-qr-card').hidden = !hasPp;
  $('pay-tools').hidden = !hasPp;
  $('pay-no-pp').hidden = hasPp;
  if (hasPp) renderQr(bill.qr_payload);
  else $('pay-no-pp').textContent = `${creator} hasn't added a PromptPay number yet. Pay the way you usually do, then tap I've paid.`;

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
    renderPaidState(current.participant.is_paid);
    toast(isPaid ? `Marked paid. ${current.creator_display_name || 'The owner'} will see it.` : 'Marked not paid');
  } catch {
    renderPaidState(current.participant.is_paid);
    toast("Couldn't save. Try again.");
  }
}

$('pay-save').addEventListener('click', saveQrPng);
$('pay-copy').addEventListener('click', copyNumber);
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
