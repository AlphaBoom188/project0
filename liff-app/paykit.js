// PayKit: paying someone back, shared by the Pay page (bill.html), the
// group-bill pay sheet, IOU settle and Account › Payment details. Also
// required by the backend (services/paymentDetails.js) so validation is one
// copy. No DOM at load; no emoji; English labels.
//
//   PayKit.BANKS                     Thai banks: code, label, short, initials, brand colour, account length and grouping
//   PayKit.findBank(text)            stored bank_name (or code/alias) -> bank or null
//   PayKit.formatAccount(bank, s)    "1234567890" -> "123-4-56789-0" (per bank)
//   PayKit.checkAccount(bank, s)     -> null when fine, else a short message
//   PayKit.promptPayKind(s)          'phone' | 'id' | 'ewallet' | null
//   PayKit.validThaiId(s)            13-digit ID / tax ID checksum
//   PayKit.checkPromptPay(s)         -> null when fine, else a short message
//   PayKit.formatPromptPay(s)        "081-234-5678" / "1-2345-67890-12-3"
//   PayKit.payload(id, amount)       Thai QR (EMVCo) PromptPay payload
//   PayKit.mount(el, opts)           QR image card + Save QR + Copy amount + PromptPay and bank rows (browser)
//
// Bank tiles use initials on the bank's brand colour until we have permission
// to show the logos. Account lengths: 10 digits for most banks; GSB, BAAC and
// GH Bank use 12. Verify the grouping against each bank's passbook before launch.
(function (root, factory) {
  const kit = factory();
  if (typeof module === 'object' && module.exports) module.exports = kit;
  else root.PayKit = kit;
}(typeof self !== 'undefined' ? self : this, () => {
  const G10 = [3, 1, 5, 1];
  const BANKS = [
    { code: 'KBANK', label: 'Kasikorn Bank (KBank)', short: 'KBank', initials: 'K', color: '#138F2D', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['kasikorn', 'kbank', 'กสิกร'] },
    { code: 'SCB', label: 'Siam Commercial Bank (SCB)', short: 'SCB', initials: 'SCB', color: '#4E2A84', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['siam commercial', 'scb', 'ไทยพาณิชย์'] },
    { code: 'BBL', label: 'Bangkok Bank (BBL)', short: 'Bangkok Bank', initials: 'BBL', color: '#1E4598', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['bangkok bank', 'bbl', 'กรุงเทพ'] },
    { code: 'KTB', label: 'Krungthai Bank (KTB)', short: 'Krungthai', initials: 'KTB', color: '#00A6E6', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['krungthai', 'krung thai', 'ktb', 'กรุงไทย'] },
    { code: 'BAY', label: 'Krungsri (BAY)', short: 'Krungsri', initials: 'BAY', color: '#FEC43B', ink: '#303236', digits: 10, groups: G10, aliases: ['krungsri', 'ayudhya', 'bay', 'กรุงศรี'] },
    { code: 'TTB', label: 'TMBThanachart (ttb)', short: 'ttb', initials: 'ttb', color: '#0050F0', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['tmbthanachart', 'ttb', 'tmb', 'thanachart', 'ทีทีบี', 'ทหารไทยธนชาต'] },
    { code: 'GSB', label: 'Government Savings Bank (GSB)', short: 'GSB', initials: 'GSB', color: '#EB198D', ink: '#FFFFFF', digits: 12, groups: [3, 3, 3, 3], aliases: ['government savings', 'gsb', 'ออมสิน'] },
    { code: 'BAAC', label: 'BAAC', short: 'BAAC', initials: 'BAAC', color: '#4B9B2B', ink: '#FFFFFF', digits: 12, groups: [3, 1, 5, 3], aliases: ['baac', 'ธ.ก.ส', 'ธกส', 'เพื่อการเกษตร'] },
    { code: 'GHB', label: 'Government Housing Bank (GH Bank)', short: 'GH Bank', initials: 'GHB', color: '#F57D23', ink: '#303236', digits: 12, groups: [3, 3, 3, 3], aliases: ['government housing', 'gh bank', 'ghb', 'อาคารสงเคราะห์'] },
    { code: 'KKP', label: 'Kiatnakin Phatra (KKP)', short: 'KKP', initials: 'KKP', color: '#635F98', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['kiatnakin', 'kkp', 'เกียรตินาคิน'] },
    { code: 'CIMB', label: 'CIMB Thai', short: 'CIMB Thai', initials: 'CIMB', color: '#7E2F36', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['cimb', 'ซีไอเอ็มบี'] },
    { code: 'UOB', label: 'UOB', short: 'UOB', initials: 'UOB', color: '#0B3979', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['uob', 'ยูโอบี'] },
    { code: 'LHB', label: 'LH Bank', short: 'LH Bank', initials: 'LH', color: '#6D6E71', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['lh bank', 'land and houses', 'lhb', 'แลนด์ แอนด์ เฮ้าส์'] },
    { code: 'TISCO', label: 'TISCO Bank', short: 'TISCO', initials: 'TIS', color: '#12549F', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['tisco', 'ทิสโก้'] },
    { code: 'ICBC', label: 'ICBC (Thai)', short: 'ICBC', initials: 'ICBC', color: '#C4161C', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['icbc', 'ไอซีบีซี'] },
    { code: 'IBANK', label: 'Islamic Bank of Thailand', short: 'Islamic Bank', initials: 'IB', color: '#184A30', ink: '#FFFFFF', digits: 10, groups: G10, aliases: ['islamic', 'ibank', 'อิสลาม'] },
  ];
  const digitsOf = (s) => String(s == null ? '' : s).replace(/\D/g, '');

  function findBank(text) {
    const t = String(text || '').trim().toLowerCase();
    if (!t) return null;
    return BANKS.find((b) => b.code.toLowerCase() === t || b.label.toLowerCase() === t || b.short.toLowerCase() === t)
      || BANKS.find((b) => b.aliases.some((a) => t.includes(a.toLowerCase()))) || null;
  }

  const group = (d, groups) => {
    const out = [];
    let i = 0;
    for (const n of groups) { if (i >= d.length) break; out.push(d.slice(i, i + n)); i += n; }
    if (i < d.length) out.push(d.slice(i));
    return out.join('-');
  };
  function formatAccount(bank, s) {
    const d = digitsOf(s);
    return bank ? group(d.slice(0, bank.digits + 3), bank.groups) : group(d, [3, 1, 5, 1, 5]);
  }
  function checkAccount(bank, s) {
    const d = digitsOf(s);
    if (!d) return null;
    if (bank) return d.length === bank.digits ? null : `${bank.short} account numbers have ${bank.digits} digits (this has ${d.length})`;
    return d.length >= 10 && d.length <= 15 ? null : 'Account numbers have 10 to 15 digits';
  }

  // Thai ID / tax ID: digits 1-12 weighted 13..2, check digit (11 - sum mod 11) mod 10.
  function validThaiId(s) {
    const d = digitsOf(s);
    if (d.length !== 13) return false;
    let sum = 0;
    for (let i = 0; i < 12; i += 1) sum += Number(d[i]) * (13 - i);
    return (11 - (sum % 11)) % 10 === Number(d[12]);
  }
  function promptPayKind(s) {
    const d = digitsOf(s);
    if (d.length === 10 && d.startsWith('0')) return 'phone';
    if (d.length === 13) return 'id';
    if (d.length === 15) return 'ewallet';
    return null;
  }
  function checkPromptPay(s) {
    const d = digitsOf(s);
    if (!d) return null;
    const kind = promptPayKind(d);
    if (!kind) return d.length <= 10 ? 'A mobile number has 10 digits and starts with 0' : 'An ID number has 13 digits';
    if (kind === 'id' && !validThaiId(d)) return "That ID number doesn't check out. Check the digits";
    return null;
  }
  function formatPromptPay(s) {
    const d = digitsOf(s);
    if (d.length <= 10 && d.startsWith('0')) return group(d, [3, 3, 4]);
    if (d.length <= 13) return group(d, [1, 4, 5, 2, 1]);
    return group(d, [3, 4, 4, 4]);
  }

  // Thai QR Payment payload (same as backend services/promptpay.js; tests compare them).
  const field = (id, v) => `${id}${String(v.length).padStart(2, '0')}${v}`;
  function crc16(text) {
    let crc = 0xffff;
    for (let i = 0; i < text.length; i += 1) {
      crc ^= text.charCodeAt(i) << 8;
      for (let b = 0; b < 8; b += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }
  function payload(id, amount) {
    const t = digitsOf(id);
    const kind = promptPayKind(t);
    if (!kind) throw new Error('Invalid PromptPay ID');
    const account = kind === 'phone' ? field('01', `0066${t.slice(1)}`) : kind === 'id' ? field('02', t) : field('03', t);
    const has = amount != null && Number(amount) > 0;
    const body = [field('00', '01'), field('01', has ? '12' : '11'), field('29', field('00', 'A000000677010111') + account), field('58', 'TH'), field('53', '764'), ...(has ? [field('54', Number(amount).toFixed(2))] : [])].join(''); // tag order as services/promptpay.js
    return `${body}6304${crc16(`${body}6304`)}`;
  }

  // ---- Browser helpers ----
  const baht = (n) => { const v = Number(n) || 0; return `฿${v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`; };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const QR_URL = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
  let qrLib = null;
  function loadQr() {
    if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
    if (window.qrcode) return Promise.resolve(window.qrcode);
    qrLib ||= new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = QR_URL;
      s.onload = () => (window.qrcode ? resolve(window.qrcode) : reject(new Error('QR library missing')));
      s.onerror = () => { qrLib = null; reject(new Error('QR unavailable')); };
      document.head.appendChild(s);
    });
    return qrLib;
  }

  // The QR as a self-contained image card: white in both themes (banks scan
  // dark on light), "PromptPay" and the payee name in text, the amount.
  async function drawCard({ payload: pl, amount, payee }) {
    const qrcode = await loadQr();
    const qr = qrcode(0, 'M');
    qr.addData(pl);
    qr.make();
    const W = 720;
    const n = qr.getModuleCount();
    const cell = Math.floor(480 / (n + 8));
    const qrSize = cell * (n + 8);
    const top = 120;
    const H = top + qrSize + (amount ? 200 : 110);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 300))]);
    const font = (w, px) => `${w} ${px}px Inter, system-ui, -apple-system, "Segoe UI", sans-serif`;
    x.fillStyle = '#FFFFFF';
    x.fillRect(0, 0, W, H);
    x.fillStyle = '#303236';
    x.textAlign = 'center';
    x.font = font(700, 44);
    x.fillText('PromptPay', W / 2, 78);
    const ox = (W - qrSize) / 2;
    x.fillStyle = '#000000';
    for (let r = 0; r < n; r += 1) for (let col = 0; col < n; col += 1) if (qr.isDark(r, col)) x.fillRect(ox + (col + 4) * cell, top + (r + 4) * cell, cell, cell);
    x.fillStyle = '#303236';
    let y = top + qrSize + 64;
    if (amount) { x.font = font(700, 64); x.fillText(baht(amount), W / 2, y); y += 64; }
    x.fillStyle = '#5C5F64';
    x.font = font(500, 32);
    if (payee) x.fillText(`to ${payee}`, W / 2, y);
    return { canvas: c, url: c.toDataURL('image/png') };
  }

  const inAppBrowser = () => typeof navigator !== 'undefined' && /\bLine\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent || '');

  // Save: the share sheet with the PNG ("Save Image"), else a download, else
  // tell the person to press and hold the image (LINE's in-app browser).
  async function saveImage(canvas, filename, { hint, toast } = {}) {
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const file = blob && typeof File === 'function' ? new File([blob], filename, { type: 'image/png' }) : null;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
    }
    if (!inAppBrowser() && 'download' in document.createElement('a')) {
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      if (toast) toast('QR saved');
      return 'downloaded';
    }
    if (hint) hint.hidden = false;
    if (toast) toast('Press and hold the QR to save');
    return 'hint';
  }

  async function copyText(text, toast) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    if (toast) toast(ok ? 'Copied' : `Couldn't copy: ${text}`);
    return ok;
  }

  // opts: { payload, amount, payee, promptpayId, bank: { name, accountName, number }, full, toast, compact }
  // full=false (a public list) shows the last 4 digits and no bank number.
  function mount(el, opts) {
    const o = { full: true, ...opts };
    const toast = o.toast || (() => {});
    const bank = o.bank && o.bank.number ? o.bank : null;
    const bk = bank ? findBank(bank.name) : null;
    const ppDigits = digitsOf(o.promptpayId);
    const rows = [];
    if (ppDigits) {
      rows.push(`<li class="pk-row"><span class="pk-tile pk-tile-pp" aria-hidden="true">PP</span><span class="pk-row-main"><span class="pk-row-title">PromptPay</span><span class="pk-row-sub">${esc(o.full ? formatPromptPay(ppDigits) : `••${ppDigits.slice(-4)}`)}</span></span>${o.full ? `<button type="button" class="pk-copy" data-pk="copy-pp" aria-label="Copy PromptPay number">Copy</button>` : ''}</li>`);
    }
    if (bank && o.full) {
      const tile = bk ? `<span class="pk-tile" style="--pk-c:${bk.color};--pk-ink:${bk.ink}" aria-hidden="true">${esc(bk.initials)}</span>` : '<span class="pk-tile" aria-hidden="true">Bank</span>';
      rows.push(`<li class="pk-row">${tile}<span class="pk-row-main"><span class="pk-row-title">${esc(bk ? bk.short : bank.name || 'Bank account')}${bank.accountName ? ` · ${esc(bank.accountName)}` : ''}</span><span class="pk-row-sub pk-num">${esc(formatAccount(bk, bank.number))}</span></span><button type="button" class="pk-copy" data-pk="copy-bank" aria-label="Copy account number">Copy</button></li>`);
    }
    el.innerHTML = `<div class="pk">
      ${o.payload ? `<figure class="pk-card"><img class="pk-qr" data-payload="${esc(o.payload)}" alt="${esc(`PromptPay QR${o.amount ? ` for ${baht(o.amount)}` : ''}${o.payee ? ` to ${o.payee}` : ''}`)}" /><figcaption class="pk-cap">Scan in any Thai bank app</figcaption></figure>
      <div class="pk-actions"><button type="button" class="pk-btn" data-pk="save" disabled>Save QR</button>${o.amount ? `<button type="button" class="pk-btn" data-pk="amount">Copy amount</button>` : ''}</div>
      <p class="pk-hint" hidden>Press and hold the QR to save it to your photos</p>` : ''}
      ${rows.length ? `<ul class="pk-rows">${rows.join('')}</ul>` : ''}
    </div>`;
    let card = null;
    if (o.payload) {
      drawCard(o).then((c) => {
        card = c;
        const img = el.querySelector('.pk-qr');
        if (img) img.src = c.url;
        const save = el.querySelector('[data-pk="save"]');
        if (save) save.disabled = false;
      }).catch(() => {
        const fig = el.querySelector('.pk-card');
        if (fig) fig.innerHTML = '<p class="pk-cap">QR unavailable. Copy the number below and pay in your bank app.</p>';
        const save = el.querySelector('[data-pk="save"]');
        if (save) save.hidden = true;
      });
    }
    el.querySelector('.pk').addEventListener('click', (e) => {
      const b = e.target.closest('[data-pk]');
      if (!b) return;
      const what = b.dataset.pk;
      if (what === 'save' && card) saveImage(card.canvas, `promptpay-${digitsOf(o.amount) || 'qr'}.png`, { hint: el.querySelector('.pk-hint'), toast });
      if (what === 'amount') copyText(Number(o.amount).toFixed(Number.isInteger(Number(o.amount)) ? 0 : 2), toast);
      if (what === 'copy-pp') copyText(ppDigits, toast);
      if (what === 'copy-bank') copyText(digitsOf(bank.number), toast);
    });
    return { ready: () => card };
  }

  return { BANKS, findBank, formatAccount, checkAccount, validThaiId, promptPayKind, checkPromptPay, formatPromptPay, payload, mount, saveImage, copyText, drawCard, loadQr, inAppBrowser, digitsOf };
}));
