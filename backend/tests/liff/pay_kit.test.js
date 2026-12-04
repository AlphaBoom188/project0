// Save QR and copy bank details (owner 2026-12-04), headless Chrome:
//   Pay page (bill.html): the QR is an image card; Copy amount / Copy PromptPay /
//     Copy account (dashes stripped, "Copied" toast); full details only on the
//     payer's own link (?p=), none on the list;
//   Save QR: Web Share with the PNG when the browser can share files, else a
//     download, else (LINE's in-app browser) "Press and hold the QR to save";
//   Payment details: bank tiles, account number formatted as typed and
//     length-checked per bank, ID-number checksum, the payer preview, Save off
//     while something is wrong.
const { BASE, OUTPUT, openTab } = require('../lib');
const { chromium } = require('playwright-core');

require('fs').mkdirSync(OUTPUT, { recursive: true });
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const call = (method, p, body) => fetch(`${BASE}/api${p}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.json());
const U = `test_paykit_ui_${Date.now().toString(36)}`;
const LINE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.10.0';

(async () => {
  await call('POST', '/users', { line_user_id: U, display_name: 'Pay Kit UI' });
  await call('PUT', `/users/${U}/payment-details`, { promptpay_id: '081-234-5678', bank_name: 'Kasikorn Bank (KBank)', bank_account_no: '123-4-56789-0', bank_account_name: 'Pay Kit UI' });
  const created = await call('POST', `/bills/${U}`, { title: 'Test dinner', total_amount: 900, split_type: 'equal', participants: [{ display_name: 'Ann' }, { display_name: 'Bo' }] });
  const bill = (await call('GET', `/bills/${U}`)).bills.find((b) => b.id === created.bill.id);
  const ann = bill.shared_bill_participants.find((p) => p.display_name === 'Ann');
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    // --- Pay page, payer's own link ---
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/liff/bill.html?id=${bill.id}&p=${ann.id}`);
    await page.waitForSelector('#pay-kit .pk-qr[src^="data:image/png"]', { timeout: 15000 });
    const alt = await page.getAttribute('#pay-kit .pk-qr', 'alt');
    assert(/PromptPay QR for ฿300 to Pay Kit UI/.test(alt), `the QR is an image card with amount and payee (alt "${alt}")`);
    const rows = await page.$$eval('#pay-kit .pk-row', (r) => r.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
    assert(rows.length === 2 && /PromptPay.*081-234-5678/.test(rows[0]) && /KBank · Pay Kit UI.*123-4-56789-0/.test(rows[1]), `full PromptPay and bank rows on the payer's link (got ${JSON.stringify(rows)})`);
    assert(await page.textContent('#pay-kit .pk-tile:not(.pk-tile-pp)') === 'K', 'the bank tile shows its initials');
    const copy = async (sel) => { await page.click(sel); await page.waitForTimeout(250); return page.evaluate(() => navigator.clipboard.readText()); };
    assert(await copy('#pay-kit [data-pk="copy-bank"]') === '1234567890', 'Copy account strips the dashes');
    assert((await page.textContent('#pay-toast')) === 'Copied', 'and says Copied');
    assert(await copy('#pay-kit [data-pk="copy-pp"]') === '0812345678', 'Copy PromptPay strips the dashes');
    assert(await copy('#pay-kit [data-pk="amount"]') === '300', 'Copy amount copies the number');

    // Save: a browser that can share files gets the share sheet with the PNG.
    await page.evaluate(() => { window.__shared = null; navigator.canShare = (d) => Boolean(d && d.files && d.files.length); navigator.share = async (d) => { window.__shared = { name: d.files[0].name, type: d.files[0].type, size: d.files[0].size }; }; });
    await page.click('#pay-kit [data-pk="save"]');
    await page.waitForFunction(() => window.__shared, null, { timeout: 5000 });
    const shared = await page.evaluate(() => window.__shared);
    assert(shared.type === 'image/png' && shared.size > 2000 && /\.png$/.test(shared.name), `Save shares the QR as a PNG file (got ${JSON.stringify(shared)})`);
    // No file sharing: a download.
    await page.evaluate(() => { navigator.canShare = () => false; });
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click('#pay-kit [data-pk="save"]')]);
    assert(dl && /\.png$/.test(dl.suggestedFilename()), 'without file sharing, Save downloads the PNG');
    assert(await page.isHidden('#pay-kit .pk-hint'), 'no press-and-hold hint when a save worked');
    await page.screenshot({ path: `${OUTPUT}/pay_kit_paypage.png`, fullPage: true });

    // --- Public list: names only ---
    await page.goto(`${BASE}/liff/bill.html?id=${bill.id}`);
    await page.waitForSelector('#list-view:not([hidden])');
    const body = await page.textContent('body');
    assert(!/0812345678|081-234-5678|123-4-56789-0|1234567890|KBank/.test(body) && (await page.$$('.pk-row')).length === 0, 'the public list shows no PromptPay or bank number');

    // --- LINE's in-app browser: no share, no download -> press and hold ---
    const lineCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: LINE_UA });
    const lp = await lineCtx.newPage();
    await lp.addInitScript(() => { navigator.canShare = () => false; });
    await lp.goto(`${BASE}/liff/bill.html?id=${bill.id}&p=${ann.id}`);
    await lp.waitForSelector('#pay-kit .pk-qr[src^="data:image/png"]', { timeout: 15000 });
    const [noDl] = await Promise.all([lp.waitForEvent('download', { timeout: 1500 }).catch(() => null), lp.click('#pay-kit [data-pk="save"]')]);
    await lp.waitForTimeout(300);
    assert(!noDl && await lp.isVisible('#pay-kit .pk-hint') && /Press and hold/.test(await lp.textContent('#pay-kit .pk-hint')), 'in LINE: "Press and hold the QR to save" instead');
    assert(await lp.evaluate(() => getComputedStyle(document.querySelector('.pk-qr')).webkitTouchCallout !== 'none'), 'the QR image allows the long-press menu');
    await lineCtx.close();

    // --- Payment details in the app ---
    const app = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const ap = await app.newPage();
    ap.on('pageerror', (e) => errors.push(e.message));
    await ap.route('https://static.line-scdn.net/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow() {}, isApiAvailable: () => false, getProfile: async () => ({ userId: '${U}', displayName: 'Pay Kit UI', pictureUrl: '' }) };` }));
    await ap.goto(`${BASE}/liff/`);
    await ap.waitForSelector('#app:not([hidden])', { timeout: 15000 });
    await openTab(ap, 'settings');
    await ap.evaluate(() => openSettingsPage('paydetails'));
    await ap.waitForSelector('#pay-bank-tiles [data-bank="KBANK"]', { state: 'attached' });
    assert((await ap.$$('#pay-bank-tiles [data-bank]')).length >= 16 && await ap.getAttribute('[data-bank="KBANK"]', 'aria-pressed') === 'true', 'a tile for every bank; the saved one is selected');
    assert(await ap.inputValue('#setting-bank-no') === '123-4-56789-0' && await ap.inputValue('#setting-promptpay') === '081-234-5678', 'saved numbers show formatted');
    await ap.waitForSelector('#pay-preview-kit .pk-qr[src^="data:image/png"]', { timeout: 15000 });
    assert((await ap.$$('#pay-preview-kit .pk-row')).length === 2, 'the preview shows what payers see: QR card, PromptPay and bank rows');
    // The chosen bank is one row; tapping it opens the 16-bank sheet.
    assert(/KBank/.test(await ap.textContent('#pay-bank-row')) && await ap.isHidden('#bank-picker-modal'), 'the chosen bank shows as one row');
    await ap.click('#pay-bank-row');
    await ap.waitForSelector('#bank-picker-modal:not([hidden]) [data-bank="GSB"]');
    await ap.click('#bank-picker-modal [data-bank="GSB"]');
    assert(await ap.isHidden('#bank-picker-modal') && /GSB/.test(await ap.textContent('#pay-bank-row')), 'picking a bank closes the sheet and updates the row');
    const err = await ap.evaluate(() => ({ cls: document.getElementById('pay-bank-no-field').classList.contains('is-invalid'), note: document.getElementById('pay-bank-note').textContent, bad: document.getElementById('pay-bank-note').classList.contains('is-bad'), color: getComputedStyle(document.getElementById('pay-bank-note')).color }));
    assert(err.cls && err.bad && err.note === 'GSB numbers have 12 digits', `the account field turns red with the reason under it (got ${JSON.stringify(err)})`);
    assert(/12 digits/.test(await ap.textContent('#pay-bank-note')) && await ap.isDisabled('#save-payment-details'), 'switching to GSB: the 10-digit number is flagged and Save is off');
    await ap.fill('#setting-bank-no', '');
    await ap.type('#setting-bank-no', '123456789012');
    assert(await ap.inputValue('#setting-bank-no') === '123-456-789-012' && !(await ap.isDisabled('#save-payment-details')), 'typing formats per bank (GSB 3-3-3-3) and clears the error');
    await ap.fill('#setting-promptpay', '');
    await ap.type('#setting-promptpay', '1101700230709');
    assert(/check out/.test(await ap.textContent('#pay-pp-note')) && await ap.isDisabled('#save-payment-details'), 'a bad ID checksum is flagged as typed');
    await ap.fill('#setting-promptpay', '');
    await ap.type('#setting-promptpay', '1101700230708');
    assert(/A phone number is safer to share/.test(await ap.textContent('#pay-pp-note')), 'a valid ID number gets "A phone number is safer to share"');
    await ap.fill('#setting-promptpay', '');
    await ap.type('#setting-promptpay', '0899999999');
    assert(await ap.inputValue('#setting-promptpay') === '089-999-9999' && /Mobile number/.test(await ap.textContent('#pay-pp-note')), 'a phone number formats and is recognised');
    const [res] = await Promise.all([ap.waitForResponse((r) => r.url().includes('/payment-details')), ap.click('#save-payment-details')]);
    const saved = (await res.json()).payment_details;
    assert(res.status() === 200 && saved.bank_name === 'Government Savings Bank (GSB)' && saved.bank_account_no === '123456789012' && saved.promptpay_id === '0899999999', `Save stores the bank and plain digits (got ${JSON.stringify(saved)})`);
    await app.close();
    assert(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await ctx.close();
  } finally {
    await browser.close();
    await call('DELETE', `/users/${U}`, { confirm: 'DELETE' });
  }
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); console.log('FAIL: crashed'); process.exit(1); });
