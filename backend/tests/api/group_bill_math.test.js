// Pure: services/groupBillMath.js (bill status, reminder digest, fastest
// payers), services/promptpay.js (Thai QR payload) and services/groupBillFlex.js
// (LINE message shapes).
const { BACKEND } = require('../lib');
const m = require(`${BACKEND}/services/groupBillMath.js`);
const pp = require(`${BACKEND}/services/promptpay.js`);
const flex = require(`${BACKEND}/services/groupBillFlex.js`);

let failures = 0;
function assert(cond, label) {
  console.log(`${cond ? 'PASS' : 'FAIL'}: ${label}`);
  if (!cond) failures += 1;
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const T = (min) => new Date(Date.UTC(2026, 10, 10, 12, min)).toISOString(); // Nov 10 2026, 19:xx Bangkok
const share = (id, amount, paidMin = null, slip = null) => ({ line_user_id: id, share: amount, paid_at: paidMin === null ? null : T(paidMin), slip_status: slip });
const bill = (id, owner, amount, shares, status = 'open', createdMin = 0) => ({ id, payer_line_user_id: owner, amount, description: id, status, created_at: T(createdMin), shares });

// --- Status ---
const rice = bill('rice', 'A', 600, [share('A', 200, 0), share('B', 200, 5), share('C', 200, null, 'pending')]);
assert(eq(m.owesOn(rice).map((s) => s.line_user_id), ['B', 'C']), 'the owner never owes on their own bill');
assert(eq(m.unpaidShares(rice).map((s) => s.line_user_id), ['C']) && !m.isFullyPaid(rice), 'C is unpaid (a pending slip is not paid)');
assert(m.unpaidTotal(rice) === 200, 'unpaid total');
assert(m.memberStatus(rice, 'A') === 'owner' && m.memberStatus(rice, 'B') === 'paid' && m.memberStatus(rice, 'C') === 'slip_pending' && m.memberStatus(rice, 'Z') === 'none', 'member statuses');
const solo = bill('solo', 'A', 50, [share('A', 50, 0)]);
assert(m.isFullyPaid(solo), 'a bill with only the owner is fully paid');
const order = bill('o', 'A', 400, [share('A', 100, 0), share('D', 100, 9), share('B', 100, 3), share('C', 100, 6)], 'paid');
assert(eq([...m.paidPositions(order)], [['B', 1], ['C', 2], ['D', 3]]), 'positions follow paid_at, owner excluded');

// --- Reminder digest ---
const taxi = bill('taxi', 'C', 90, [share('C', 45, 0), share('B', 45)]);
const cake = bill('cake', 'B', 300, [share('B', 100, 0), share('A', 100), share('C', 100)], 'cancelled');
const d = m.reminderDigest([rice, taxi, cake, order]);
assert(d.openBills === 2 && eq(d.rows, [{ line_user_id: 'C', owed: 200, bills: 1 }, { line_user_id: 'B', owed: 45, bills: 1 }]), `digest: open bills only, largest first (got ${JSON.stringify(d)})`);
const sum = m.reminderDigest([bill('x', 'A', 30, [share('A', 10, 0), share('B', 10.1), share('C', 9.9)]), bill('y', 'C', 20, [share('C', 10, 0), share('B', 10.2)])]);
assert(sum.rows[0].line_user_id === 'B' && sum.rows[0].owed === 20.3 && sum.rows[0].bills === 2, 'digest sums across bills in cents');
assert(eq(m.reminderDigest([]), { openBills: 0, rows: [] }), 'no bills -> nothing to remind');

// --- Fastest payers ---
const from = T(-60);
const to = T(600);
const b1 = bill('b1', 'A', 300, [share('A', 100, 0), share('B', 100, 2), share('C', 100, 4)], 'paid');
const b2 = bill('b2', 'B', 300, [share('B', 100, 10), share('C', 100, 11), share('A', 100, 15)], 'paid', 10);
const b3 = bill('b3', 'C', 200, [share('C', 100, 20), share('B', 100, 21)], 'open', 20);
const b4 = bill('b4', 'A', 200, [share('A', 100, 30), share('B', 100, 31)], 'cancelled', 30);
const lb = m.leaderboard([b1, b2, b3, b4], from, to);
assert(eq(lb.rows, [
  { line_user_id: 'B', first: 2, second: 0, third: 0 },
  { line_user_id: 'C', first: 1, second: 1, third: 0 },
  { line_user_id: 'A', first: 0, second: 1, third: 0 },
]), `leaderboard counts 1st/2nd/3rd, cancelled bills ignored (got ${JSON.stringify(lb.rows)})`);
assert(eq(lb.topHost, { line_user_id: 'A', bills: 1 }) || eq(lb.topHost, { line_user_id: 'B', bills: 1 }) || eq(lb.topHost, { line_user_id: 'C', bills: 1 }), 'top host: most bills created');
const lbOut = m.leaderboard([b1], T(100), T(200));
assert(lbOut.rows.length === 0 && lbOut.topHost === null, 'outside the window: nothing');

// --- PromptPay ---
assert(pp.crc16('123456789') === '29B1', 'CRC-16/CCITT-FALSE check value');
assert(pp.normalizePromptPayId('081-234-5678') === '0812345678' && pp.normalizePromptPayId('1 2345 67890 12 3') === '1234567890123'
  && pp.normalizePromptPayId('123456789012345') === '123456789012345' && pp.normalizePromptPayId('12345') === null && pp.normalizePromptPayId('8123456789') === null, 'ID normalization');
const staticQr = pp.promptPayPayload('0812345678');
assert(staticQr.startsWith('000201010211') && staticQr.includes('29370016A000000677010111011300668123456785802TH5303764') && !staticQr.includes('5406'), `static phone QR (got ${staticQr})`);
assert(staticQr.slice(-8, -4) === '6304' && staticQr.slice(-4) === pp.crc16(staticQr.slice(0, -4)), 'ends with tag 63 and its own CRC');
const withAmount = pp.promptPayPayload('0812345678', 162);
assert(withAmount.startsWith('000201010212') && withAmount.includes('5406162.00'), 'dynamic QR with the amount');
assert(pp.promptPayPayload('1234567890123', 1).includes('02131234567890123') && pp.promptPayPayload('123456789012345').includes('0315123456789012345'), 'national ID and e-wallet targets');
let threw = false;
try { pp.promptPayPayload('nope'); } catch { threw = true; }
assert(threw, 'an invalid ID throws');
assert(pp.formatPromptPayId('0812345678') === '081-234-5678' && pp.formatPromptPayId('1234567890123') === '1-2345-67890-12-3', 'display formatting');

// --- Flex shapes ---
process.env.LIFF_ID = '1234567890-abcdefgh';
const card = flex.billCard({ bill: { id: 'b-1', description: 'Swensen', amount: 300 }, ownerName: 'Ann', members: [{ name: 'Ann', share: 100, isOwner: true }, { name: 'Bo', share: 100, paid: true }, { name: 'Cee', share: 100 }] });
const json = JSON.stringify(card);
assert(card.type === 'flex' && card.contents.type === 'bubble' && card.altText.includes('Swensen'), 'bill card is a flex bubble');
assert(json.includes('https://liff.line.me/1234567890-abcdefgh?groupbill=b-1') && json.includes('Pay my share') && json.includes('See the bill'), 'Pay my share and See the bill open the bill in the LIFF app');
assert(json.includes('Swensen · ฿300') && json.includes('1 of 2 paid') && json.includes('฿100 to go') && json.includes('#E65416') && !card.quickReply, 'total in the title, progress in Ember, no quick replies');
assert(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(json), 'no emoji in the card');
const many = flex.billCard({ bill: { id: 'b', description: null, amount: 1 }, ownerName: 'A', members: Array.from({ length: 25 }, (_, i) => ({ name: `M${i}`, share: 1, isOwner: i === 0 })) });
assert(JSON.stringify(many).includes('and 21 more still owe') && JSON.stringify(many).includes('Shared bill'), 'long lists: 3 who owe then "and n more"; untitled bills get a name');
const paid = flex.paidText({ payerName: 'Bo', amount: 162, billTitle: 'gift', paidCount: 3, totalCount: 4 });
assert(paid.text === 'Bo paid ฿162 for gift · 3 of 4 paid', `paid text (got ${JSON.stringify(paid.text)})`);
const mention = flex.mentionMessage(['U1', 'U2', 'U1'], 'please pay');
assert(mention.type === 'textV2' && mention.text === '{m0} {m1} please pay' && mention.substitution.m1.mentionee.userId === 'U2', 'textV2 mention, de-duplicated');
assert(flex.mentionMessage(['U1', 'U2', 'U3', 'U4', 'U5'], 'x').text === '{m0} {m1} {m2} and 2 more x', 'tags at most 3 people, then "and n more"');
assert(flex.mentionMessage([], 'x') === null, 'nobody to mention -> null');
const board = JSON.stringify(flex.leaderboardCard({ groupId: 'Cabc', period: 'November 2026', rows: [{ name: 'Benz', first: 3, second: 1, third: 0 }], topHostName: 'tty', billCount: 9 }));
assert(board.includes('Fastest payers') && board.includes('"text":"1×3"') && board.includes('"text":"2×1"') && board.includes('"text":"3×0"') && !board.includes('1 ×3') && board.includes('Places from 9 bills · top host: tty') && board.includes('?group=Cabc'), 'leaderboard card: medal counts, footer');
assert(JSON.stringify(flex.leaderboardCard({ groupId: 'C', period: 'p', rows: [], topHostName: null })).includes('No payments yet this month.'), 'empty leaderboard');
const remind = JSON.stringify(flex.reminderCard({ groupId: 'Cabc', openBills: 3, bills: [{ title: 'Dinner', ownerName: 'Mint', owe: 4, toGo: 1200 }] }));
assert(remind.includes('Still open: 3 bills') && remind.includes('Dinner · Mint') && remind.includes('4 owe · ฿1,200') && remind.includes('Pay or see who owes'), 'still-open card: one line per bill');
const cancelled = JSON.stringify(flex.cancelledCard({ bill: { id: 'b', description: 'gift', amount: 3402 }, byName: 'Benz', hostName: 'Ann', refunds: [{ name: 'Bo', share: 200 }, { name: 'Cee', share: 150 }] }));
assert(cancelled.includes('Cancelled by Benz') && cancelled.includes('gift · ฿3,402') && cancelled.includes('Ann pays Bo back ฿200') && cancelled.includes('Ann pays Cee back ฿150') && !cancelled.includes('Was unpaid'), 'cancelled card: who gets money back'); 
assert(JSON.stringify(flex.cancelledCard({ bill: { id: 'b', description: 'ข้าว', amount: 600 }, byName: 'Ann', hostName: 'Ann', refunds: [{ name: 'Bo', share: 200 }] })).includes('Ann คืน Bo ฿200'), 'cancelled card (Thai): "Ann คืน Bo ฿200"');
const full = JSON.stringify(flex.fullyPaidCard({ bill: { id: 'b', description: 'กระเพรา', amount: 128 }, payers: [{ name: 'gene', share: 64, position: 1 }], ownerName: 'Ann', days: 2 })).replace(/\u200B/g, '');
assert(full.includes('จ่ายครบ 1 จาก 1') && full.includes('จ่ายครบใน 2 วัน') && full.includes('ดูบิล'), 'fully-paid card (Thai bill -> Thai)');
{
  // A ฿600 bill split 3 ways, host Ann: ฿400 comes back, not ฿600; no gap above the button.
  const fp3 = flex.fullyPaidCard({ bill: { id: 'b', description: 'dinner', amount: 600 }, payers: [{ name: 'Bo', share: 200, position: 1 }, { name: 'Cee', share: 200, position: 2 }], ownerName: 'Ann', days: 1 });
  const j = JSON.stringify(fp3);
  assert(j.includes('฿400 back to Ann') && !j.includes('฿600 back') && fp3.contents.footer.paddingTop === '0px', 'fully paid: the host\'s own share is not counted; footer has no top padding');
  const unpaid = flex.billCard({ bill: { id: 'b', description: 'dinner', amount: 600 }, ownerName: 'Ann', members: [{ name: 'Ann', share: 200, isOwner: true, paid: true }, { name: 'Bo', share: 200, paid: true }, { name: 'Cee', share: 200, paid: false }] });
  assert(JSON.stringify(unpaid).includes('1 of 2 paid (not counting Ann)'), 'new bill progress says the host is not counted');
  assert(flex.paidText({ payerName: 'Bo', amount: 200, billTitle: 'ข้าว', paidCount: 1, totalCount: 2 }).text === 'Bo จ่ายค่าข้าว ฿200 แล้ว · ครบ 1 จาก 2 คน', 'someone paid (Thai)');
  const dig = flex.reminderCard({ groupId: 'C', openBills: 2, bills: [{ title: 'a', ownerName: 'Ann', owe: 1, toGo: 5, due: 'Due today', dueDays: 0 }, { title: 'b', ownerName: 'Ann', owe: 1, toGo: 5, due: 'Overdue 2 days', dueDays: -2 }] });
  const dj = JSON.stringify(dig);
  assert(/"text":"Due today"[^}]*"color":"#A33A0D"/.test(dj) && /"text":"Overdue 2 days"[^}]*"color":"#B42318"/.test(dj), 'digest: Due today in Ember, overdue in red');
}

// --- Avatar stack (paid row on the bill and fully-paid cards) ---
{
  const pic = (i) => `https://profile.line-scdn.net/0h${i}`;
  const members = (n, paidN, withPics = true) => Array.from({ length: n }, (_, i) => ({ name: i % 2 ? `Ploy ${i}` : `น้อง${i}`, share: 10, isOwner: i === 0, paid: i > 0 && i <= paidN, pictureUrl: withPics && i % 3 ? pic(i) : null }));
  const images = (c) => (JSON.stringify(c).match(/"type":"image","url":"https:\/\/profile\.line-scdn\.net/g) || []).length; // avatars only (icon tiles may be images too)
  const circles = (c) => (JSON.stringify(c).match(/"position":"absolute"/g) || []).length;
  const c4 = flex.billCard({ bill: { id: 'b', description: 'Dinner', amount: 40 }, ownerName: 'Ann', members: members(4, 3) });
  const c40 = flex.billCard({ bill: { id: 'b', description: 'Dinner', amount: 400 }, ownerName: 'Ann', members: members(40, 30) });
  const j40 = JSON.stringify(c40);
  assert(circles(c4) === 3 && j40.includes('30 paid') && JSON.stringify(c4).includes('3 paid'), 'one circle per payer, one "n paid" label');
  assert(circles(c40) === 6 && j40.includes('"+25"') && images(c40) <= 5, `40 people: at most 5 avatars then "+25" (got ${circles(c40)} circles, ${images(c40)} images)`);
  const c12 = flex.billCard({ bill: { id: 'b', description: 'Dinner', amount: 400 }, ownerName: 'Ann', members: members(12, 7) });
  assert(Math.abs(j40.length - JSON.stringify(c12).length) < 150, `card JSON size roughly constant for 12 vs 40 people (${JSON.stringify(c12).length} vs ${j40.length})`);
  const stack = c40.contents.body.contents.find((b) => b.height === '28px' && b.layout === 'horizontal');
  assert(stack && stack.contents[0].width === '128px' && stack.contents[1].wrap === false, 'stack is one fixed 28px row: 6 overlapping circles in a 128px box, one-line label');
  const evilStack = JSON.stringify(flex.avatarStack([{ name: 'Bo', pictureUrl: 'https://evil.example/a.jpg' }], '1 paid'));
  assert(!evilStack.includes('"type":"image"') && evilStack.includes('"text":"B"'), 'a non-LINE picture falls back to initials');
  const noPics = flex.billCard({ bill: { id: 'b', description: 'Dinner', amount: 40 }, ownerName: 'Ann', members: members(4, 3, false) });
  const jn = JSON.stringify(noPics);
  assert(images(noPics) === 0 && jn.includes('"text":"P"') && jn.includes('"text":"น"') && jn.includes('#ECEBE5') && jn.includes('#303236'), 'no pictures: initials on a beige circle in #303236');
  const evil = flex.billCard({ bill: { id: 'b', description: 'x', amount: 2 }, ownerName: 'A', members: [{ name: 'A', share: 1, isOwner: true }, { name: 'Bo', share: 1, paid: true, pictureUrl: 'https://evil.example/profile.line-scdn.net/a.jpg' }, { name: 'Cy', share: 1, paid: true, pictureUrl: 'http://profile.line-scdn.net/a' }] });
  assert(images(evil) === 0 && !JSON.stringify(evil).includes('evil.example') && !JSON.stringify(evil).includes('http://'), 'only https LINE CDN pictures reach a Flex image url');
  assert(flex.initials('Ann Lee') === 'AL' && flex.initials('เจน') === 'จ' && flex.initials('') === '?', 'initials: Latin first+last, Thai first consonant');
  const thai = JSON.stringify(flex.billCard({ bill: { id: 'b', description: 'ข้าว', amount: 40 }, ownerName: 'Ann', members: members(10, 8) }));
  assert(thai.replace(/\u200B/g, '').includes('จ่ายแล้ว 8 คน') && thai.includes('"+3"'), 'Thai label "จ่ายแล้ว 8 คน"');
  const fp = (n) => flex.fullyPaidCard({ bill: { id: 'b', description: 'Dinner', amount: 100 }, payers: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, share: 1, position: i + 1, pictureUrl: pic(i) })), ownerName: 'Ann', days: 2 });
  const f4 = JSON.stringify(fp(4));
  const f40 = JSON.stringify(fp(40));
  assert(f4.includes('Paid in 2 days') && images(fp(4)) === 4 && !f4.includes('"+'), 'fully paid, 4 payers: 4 pictures, "Paid in 2 days"');
  assert(f40.includes('Paid in 2 days') && f40.includes('"+35"') && images(fp(40)) === 5 && Math.abs(f40.length - JSON.stringify(fp(6)).length) < 100, 'fully paid, 40 payers: 5 pictures + "+35", same size as 6');
  assert(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(j40 + f40), 'no emoji in the stack');
}

// --- Member balances (Groups page) ---
{
  const bills = [
    bill('rice', 'A', 600, [share('A', 200, 0), share('B', 200, 5), share('C', 200)]),
    bill('taxi', 'C', 90, [share('C', 45, 0), share('B', 45)]),
    bill('old', 'B', 100, [share('B', 50, 0), share('A', 50)], 'paid'),
    bill('gone', 'A', 100, [share('A', 50, 0), share('C', 50)], 'cancelled'),
  ];
  const rows = m.memberBalances(bills, 'C', ['A', 'B', 'C']);
  assert(eq(rows.map((r) => [r.line_user_id, r.owes_me, r.i_owe, r.unpaid_total, r.unpaid_bills]), [['A', 0, 200, 0, 0], ['B', 45, 0, 45, 1], ['C', 0, 0, 200, 1]]), `balances from C's side, open bills only (got ${JSON.stringify(rows)})`);
  const fromA = m.memberBalances(bills, 'A', ['A', 'B', 'C']);
  assert(fromA.find((r) => r.line_user_id === 'C').owes_me === 200 && fromA.find((r) => r.line_user_id === 'B').owes_me === 0, 'A is owed 200 by C, nothing by B (paid)');
  assert(eq(m.memberBalances(bills, 'C', ['B']).map((r) => r.line_user_id), ['B']), 'only the members asked for');
  assert(m.memberBalances([bill('x', 'A', 0.3, [share('A', 0.1, 0), share('B', 0.1), share('C', 0.1)])], 'A', ['B', 'C']).every((r) => r.owes_me === 0.1), 'cents stay exact');
}

// --- dueStatus (migration 031 due dates) ---
{
  const T = '2026-12-31';
  assert(m.dueStatus(null, T) === null && m.dueStatus('2027-01-02', T) === null, 'no date, or 2+ days away: nothing');
  assert(m.dueStatus('2027-01-01', T).en === 'Due tomorrow' && m.dueStatus('2027-01-01', T).days === 1, 'across the year end: due tomorrow');
  assert(m.dueStatus('2026-12-31', T).en === 'Due today' && m.dueStatus('2026-12-31', T).th === 'ครบกำหนดวันนี้', 'due today, both languages');
  assert(m.dueStatus('2026-12-30', T).en === 'Overdue 1 day' && m.dueStatus('2026-12-01T00:00:00', T).en === 'Overdue 30 days', 'overdue: singular, plural, timestamp input');
}

process.exit(failures ? 1 : 0);
