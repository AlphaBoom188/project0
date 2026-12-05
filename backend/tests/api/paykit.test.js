// liff-app/paykit.js (shared with the backend) and the payment-details rules:
// bank lookup and per-bank account formatting and length, PromptPay kinds and
// the ID-number checksum, payload parity with services/promptpay.js; then over
// REST: PUT /users/:u/payment-details refuses a bad checksum or a wrong-length
// account for the chosen bank, and the public Pay page shows full details only
// on a payer's own link (?p=), never on the list.
const { BASE, BACKEND } = require('../lib');
const PayKit = require(`${BACKEND}/../liff-app/paykit.js`);
const { promptPayPayload } = require(`${BACKEND}/services/promptpay.js`);

let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const call = (method, p, body) => fetch(`${BASE}/api${p}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
// A valid 13-digit ID from 12 digits (mod-11 check digit).
const withCheck = (d12) => { let s = 0; for (let i = 0; i < 12; i += 1) s += Number(d12[i]) * (13 - i); return d12 + ((11 - (s % 11)) % 10); };

(async () => {
  // --- Banks ---
  assert(PayKit.BANKS.length >= 16 && ['KBANK', 'SCB', 'BBL', 'KTB', 'BAY', 'TTB', 'GSB', 'BAAC', 'GHB', 'KKP', 'CIMB', 'UOB'].every((c) => PayKit.BANKS.some((b) => b.code === c)), 'every major Thai bank has a tile');
  assert(PayKit.BANKS.every((b) => /^#[0-9A-F]{6}$/i.test(b.color) && b.initials && b.digits >= 10 && b.groups.reduce((a, n) => a + n, 0) === b.digits), 'each bank: brand colour, initials, length matching its grouping');
  assert(PayKit.findBank('Kasikorn Bank (KBank)').code === 'KBANK' && PayKit.findBank('kbank').code === 'KBANK' && PayKit.findBank('ธนาคารกสิกรไทย').code === 'KBANK', 'stored names, codes and Thai names find the bank');
  assert(PayKit.findBank('ออมสิน').code === 'GSB' && PayKit.findBank('TMBThanachart (ttb)').code === 'TTB' && PayKit.findBank('Some Credit Union') === null, 'aliases; unknown banks are null');
  const kb = PayKit.findBank('KBANK');
  const gsb = PayKit.findBank('GSB');
  assert(PayKit.formatAccount(kb, '1234567890') === '123-4-56789-0' && PayKit.formatAccount(kb, '123-4-5') === '123-4-5', 'KBank formats 3-1-5-1 as typed');
  assert(PayKit.formatAccount(gsb, '123456789012') === '123-456-789-012', 'GSB formats its 12 digits');
  assert(PayKit.checkAccount(kb, '123-4-56789-0') === null && /10 digits/.test(PayKit.checkAccount(kb, '12345')), 'KBank: 10 digits or a message');
  assert(/12 digits/.test(PayKit.checkAccount(gsb, '1234567890')), 'GSB: a 10-digit number is refused');
  assert(PayKit.checkAccount(null, '1234567890') === null && PayKit.checkAccount(kb, '') === null, 'unknown bank: 10-15 digits; empty is fine');

  // --- PromptPay ---
  const id = withCheck('110170023070');
  assert(PayKit.validThaiId(id) && !PayKit.validThaiId(`${id.slice(0, 12)}${(Number(id[12]) + 1) % 10}`), 'ID-number checksum: right digit passes, wrong digit fails');
  assert(PayKit.promptPayKind('081-234-5678') === 'phone' && PayKit.promptPayKind(id) === 'id' && PayKit.promptPayKind('123456789012345') === 'ewallet' && PayKit.promptPayKind('12345') === null, 'kinds: phone, ID, e-wallet');
  assert(PayKit.checkPromptPay('0812345678') === null && PayKit.checkPromptPay(id) === null && /check out/.test(PayKit.checkPromptPay(`${id.slice(0, 12)}${(Number(id[12]) + 1) % 10}`)) && /10 digits/.test(PayKit.checkPromptPay('08123')), 'checkPromptPay messages');
  assert(PayKit.formatPromptPay('0812345678') === '081-234-5678' && PayKit.formatPromptPay(id) === `${id[0]}-${id.slice(1, 5)}-${id.slice(5, 10)}-${id.slice(10, 12)}-${id[12]}`, 'display formats');
  for (const [pid, amt] of [['0812345678', 150], [id, null], ['123456789012345', 99.5], ['0899999999', 1250]]) {
    assert(PayKit.payload(pid, amt) === promptPayPayload(pid, amt), `payload matches the backend for ${pid.slice(0, 3)}… ${amt}`);
  }

  // --- REST ---
  const U = `test_paykit_${Date.now().toString(36)}`;
  await call('POST', '/users', { line_user_id: U, display_name: 'Pay Kit' });
  try {
    let r = await call('PUT', `/users/${U}/payment-details`, { promptpay_id: `${id.slice(0, 12)}${(Number(id[12]) + 1) % 10}` });
    assert(r.status === 400 && /check out/.test(r.body.error), 'a bad ID checksum is refused');
    r = await call('PUT', `/users/${U}/payment-details`, { bank_name: 'Government Savings Bank (GSB)', bank_account_no: '123-4-56789-0' });
    assert(r.status === 400 && /12 digits/.test(r.body.error), 'a 10-digit GSB number is refused');
    r = await call('PUT', `/users/${U}/payment-details`, { promptpay_id: '081-234-5678', bank_name: 'Kasikorn Bank (KBank)', bank_account_no: '123-4-56789-0', bank_account_name: 'Pay Kit' });
    assert(r.status === 200 && r.body.payment_details.promptpay_id === '0812345678' && r.body.payment_details.bank_account_no === '1234567890', 'valid details save without dashes');

    const bill = await call('POST', `/bills/${U}`, { title: 'Test dinner', total_amount: 600, split_type: 'equal', participants: [{ display_name: 'Me' }, { display_name: 'Ann' }] });
    const listed = (await call('GET', `/bills/${U}`)).body.bills.find((b) => b.id === bill.body.bill.id);
    const ann = listed.shared_bill_participants.find((p) => p.display_name === 'Ann');
    const list = await call('GET', `/bills/public/${listed.id}`);
    const listJson = JSON.stringify(list.body);
    assert(list.status === 200 && !list.body.bill.pay_to && !/0812345678|1234567890|Kasikorn|promptpay/i.test(listJson), 'the public list carries no PromptPay or bank details');
    const own = await call('GET', `/bills/public/${listed.id}?p=${ann.id}`);
    const p = own.body.bill.pay_to;
    assert(own.status === 200 && p && p.promptpay_id === '0812345678' && p.bank_account_no === '1234567890' && p.bank_name === 'Kasikorn Bank (KBank)' && p.bank_account_name === 'Pay Kit', "the payer's own link has the full PromptPay number and bank details");
    assert(own.body.bill.qr_payload === promptPayPayload('0812345678', own.body.bill.participant.amount_owed) && Number(own.body.bill.participant.amount_owed) > 0, 'and the QR for exactly their share');

    // Paid or settled: the link stops carrying the full numbers (owner 2026-12-05).
    const fullNumbers = (body) => /0812345678|1234567890|Kasikorn/.test(JSON.stringify(body));
    await call('PATCH', `/bills/public/${listed.id}/participants/${ann.id}`, { is_paid: true });
    let paid = await call('GET', `/bills/public/${listed.id}?p=${ann.id}`);
    assert(paid.status === 200 && paid.body.bill.participant.is_paid && paid.body.bill.pay_to === null && paid.body.bill.qr_payload === null && paid.body.bill.promptpay_last4 === '5678' && !fullNumbers(paid.body), 'a paid share: no full PromptPay or bank number, no QR, last 4 only');
    await call('PATCH', `/bills/public/${listed.id}/participants/${ann.id}`, { is_paid: false });
    paid = await call('GET', `/bills/public/${listed.id}?p=${ann.id}`);
    assert(paid.body.bill.pay_to && paid.body.bill.pay_to.promptpay_id === '0812345678' && paid.body.bill.qr_payload, 'marked unpaid again: the details come back');
    const db = require('@supabase/supabase-js').createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    await db.from('shared_bills').update({ status: 'settled' }).eq('id', listed.id);
    const closed = await call('GET', `/bills/public/${listed.id}?p=${ann.id}`);
    assert(closed.body.bill.status === 'settled' && closed.body.bill.pay_to === null && closed.body.bill.qr_payload === null && !fullNumbers(closed.body), 'a settled bill: no full numbers even for an unpaid share');
  } finally {
    await call('DELETE', `/users/${U}`, { confirm: 'DELETE' });
  }
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); console.log('FAIL: crashed'); process.exit(1); });
