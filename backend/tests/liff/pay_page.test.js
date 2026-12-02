// Public Pay page (liff-app/bill.html): ?id=<bill>&p=<participant> shows only
// that payer's share with the creator's PromptPay QR, Save QR / Copy number
// and "I've paid"; without p, names with paid or unpaid only. No LIFF login
// here. qrcode-generator (cdnjs) is stubbed so the QR checks run offline.
const { BASE, OUTPUT } = require('../lib');
const { chromium } = require('playwright-core');

require('fs').mkdirSync(OUTPUT, { recursive: true });
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const USER = `test_paypage_${Date.now()}`;
// Same calls bill.js makes: addData/make/createSvgTag plus getModuleCount/isDark for the PNG.
const QR_STUB = `window.qrcode = function () { let d = ''; return { addData(x) { d = x; }, make() {}, getModuleCount() { return 21; },
  isDark(r, c) { return (r + c) % 2 === 0; }, createSvgTag() { return '<svg data-qr="' + d + '" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'; } }; };`;

async function api(path, options = {}) {
  const res = await fetch(`${BASE}/api${path}`, { headers: { 'Content-Type': 'application/json' }, ...options });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function openPage(browser, query, { blockQr = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/**', (route) => (blockQr ? route.abort() : route.fulfill({ contentType: 'application/javascript', body: QR_STUB })));
  await page.goto(`${BASE}/liff/bill.html${query}`);
  return { page, errors, context };
}

(async () => {
  let browser;
  try {
    await api('/users', { method: 'POST', body: JSON.stringify({ line_user_id: USER, display_name: 'Nok' }) });
    await api(`/users/${USER}/payment-details`, { method: 'PUT', body: JSON.stringify({ promptpay_id: '0812345678' }) });
    const created = await api(`/bills/${USER}`, {
      method: 'POST',
      body: JSON.stringify({ title: 'Lunch', total_amount: 600, split_type: 'custom', participants: [{ display_name: 'Ann', amount_owed: 250 }, { display_name: 'Ben', amount_owed: 350 }] }),
    });
    assert(created.status === 201, `bill created (got ${created.status})`);
    const bill = created.body.bill;
    const ann = bill.shared_bill_participants.find((p) => p.display_name === 'Ann');
    browser = await chromium.launch({ channel: 'chrome' });

    // --- Ann's Pay page ---
    const { page, errors, context } = await openPage(browser, `?id=${bill.id}&p=${ann.id}`);
    await page.waitForSelector('#pay-view:not([hidden])', { timeout: 15000 });
    await page.waitForSelector('#pay-qr svg', { timeout: 5000 }).catch(() => {});
    assert((await page.textContent('#pay-title')) === 'Pay Nok' && (await page.textContent('#pay-bill')) === 'Lunch', 'title "Pay <creator>" and the bill title');
    assert((await page.textContent('#pay-amount')) === '฿250', `big amount is Ann's share (got ${await page.textContent('#pay-amount')})`);
    assert((await page.textContent('#pay-meta')) === 'PromptPay ••5678', `PromptPay last 4 only (got ${await page.textContent('#pay-meta')})`);
    assert(await page.isHidden('#pay-status') && (await page.textContent('#pay-done')) === "I've paid", 'unpaid: no Paid pill, main button says I\'ve paid');
    assert(await page.isHidden('#list-view') && await page.isHidden('#pay-no-pp'), 'list view and the no-PromptPay note stay hidden');
    const qr = await page.getAttribute('#pay-qr svg', 'data-qr').catch(() => null);
    assert(qr && qr.startsWith('000201010212') && qr.includes('5406250.00'), 'PromptPay QR for exactly ฿250.00');
    assert((await page.textContent('#pay-qr-card')).includes('Scan in any Thai bank app') && (await page.getAttribute('#pay-qr-card img.pp-logo', 'alt')) === 'PromptPay', 'white QR card with the PromptPay logo and the scan hint');
    const body = await page.textContent('body');
    assert(!body.includes('Ben') && !body.includes('350') && !body.includes('600') && !body.includes('0812345678'), 'no other payer, their amount, the total or the full number on the page');
    const qrBg = await page.$eval('#pay-qr-card', (n) => getComputedStyle(n).backgroundColor);
    assert(qrBg === 'rgb(255, 255, 255)', `QR card is white (got ${qrBg})`);
    const btn = await page.$eval('#pay-done', (n) => ({ bg: getComputedStyle(n).backgroundColor, w: n.getBoundingClientRect().width, h: n.getBoundingClientRect().height, bottom: n.getBoundingClientRect().bottom }));
    assert(btn.bg === 'rgb(48, 50, 54)' && btn.w >= 340 && btn.h >= 44 && btn.bottom > 760, `full-width dark main button at the bottom (got ${JSON.stringify(btn)})`);
    const small = await page.$$eval('button:not([hidden])', (ns) => ns.filter((n) => n.offsetParent && n.getBoundingClientRect().height < 44).map((n) => n.id));
    assert(small.length === 0, `tap targets at least 44px (small: ${JSON.stringify(small)})`);
    await page.screenshot({ path: `${OUTPUT}/pay_page.png`, fullPage: true });

    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click('#pay-save')]);
    assert(download && download.suggestedFilename() === 'promptpay-qr.png', 'Save QR to photos downloads a PNG');
    await page.click('#pay-copy');
    await page.waitForSelector('#pay-toast:not([hidden])', { timeout: 3000 }).catch(() => {});
    const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    assert(clip === '0812345678', `Copy number copies the PromptPay number (got ${clip})`);

    await page.click('#pay-done');
    await page.waitForFunction(() => document.getElementById('pay-done').textContent === 'Paid', null, { timeout: 10000 }).catch(() => {});
    let after = await api(`/bills/public/${bill.id}?p=${ann.id}`);
    assert(after.body.bill && after.body.bill.participant.is_paid === true && !(await page.isHidden('#pay-status')), "I've paid marks Ann paid and shows Paid");
    await page.click('#pay-undo');
    await page.waitForFunction(() => document.getElementById('pay-done').textContent === "I've paid", null, { timeout: 10000 }).catch(() => {});
    after = await api(`/bills/public/${bill.id}?p=${ann.id}`);
    assert(after.body.bill.participant.is_paid === false, 'Undo marks it unpaid again');
    assert(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
    await context.close();

    // --- The whole bill without p: names and paid/unpaid, no amounts; a name opens its Pay page ---
    const list = await openPage(browser, `?id=${bill.id}`);
    await list.page.waitForSelector('#list-view:not([hidden])', { timeout: 15000 });
    const rows = await list.page.$$eval('#list-people .pay-person', (ns) => ns.map((n) => n.textContent.trim()));
    assert(JSON.stringify(rows) === JSON.stringify(['AnnUnpaid', 'BenUnpaid']), `names with paid state (got ${JSON.stringify(rows)})`);
    const listBody = await list.page.textContent('body');
    assert(!listBody.includes('250') && !listBody.includes('350'), 'no amounts in the list');
    await list.page.click('#list-people .pay-person >> nth=1');
    await list.page.waitForSelector('#pay-view:not([hidden])', { timeout: 15000 });
    assert((await list.page.textContent('#pay-amount')) === '฿350' && list.page.url().includes('&p='), 'tapping a name opens that Pay page');
    await list.context.close();

    // --- QR library blocked: the number still works ---
    const blocked = await openPage(browser, `?id=${bill.id}&p=${ann.id}`, { blockQr: true });
    await blocked.page.waitForFunction(() => document.querySelector('#pay-qr p'), null, { timeout: 15000 }).catch(() => {});
    assert((await blocked.page.textContent('#pay-qr')).startsWith('QR unavailable') && !(await blocked.page.isHidden('#pay-copy')), 'QR blocked: "QR unavailable", Copy number stays');
    await blocked.context.close();

    // --- A bad link ---
    const bad = await openPage(browser, `?id=${bill.id}&p=00000000-0000-0000-0000-000000000000`);
    await bad.page.waitForSelector('#pay-error:not([hidden])', { timeout: 15000 }).catch(() => {});
    assert((await bad.page.textContent('#pay-error')).includes("doesn't work any more"), 'unknown payer: a plain error');
    await bad.context.close();
  } catch (e) {
    assert(false, `suite crashed: ${e.message}`);
  } finally {
    if (browser) await browser.close();
    await api(`/users/${USER}`, { method: 'DELETE', body: JSON.stringify({ confirm: 'DELETE' }) });
    process.exit(failures ? 1 : 0);
  }
})();
