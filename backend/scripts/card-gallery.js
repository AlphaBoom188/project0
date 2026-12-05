#!/usr/bin/env node
// Card gallery: builds every LINE card the bot can send, filled with made-up
// sample data, and pushes them to the owner (OWNER_LINE_USER_ID) so they can
// be screenshotted and reviewed. Real builders, real styling; nothing is read
// from or written to the database.
//
//   node scripts/card-gallery.js            Thai (default)
//   node scripts/card-gallery.js --lang en  English
//   node scripts/card-gallery.js --dry      build only, no push
//   node scripts/card-gallery.js --from 25  start at card 25
//   node scripts/card-gallery.js --only 3,5 send just those cards
//
// Batches of up to 4 cards plus a header naming them (LINE allows 5 messages
// per push; each push counts once against the monthly quota, about 9 here).
// Every postback button is rewritten to "act=preview", which the bot ignores,
// so tapping Undo / Mark paid / Save on a gallery card changes nothing.
// Links that open the app (LIFF) are left as they are.
require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
const chat = require('../services/chatCards');
const group = require('../services/groupBillFlex');
const { reminderCard } = require('../services/reminderNotify');

const args = process.argv.slice(2);
const lang = args.includes('--lang') ? args[args.indexOf('--lang') + 1] : 'th';
const dry = args.includes('--dry');
const from = args.includes('--from') ? Number(args[args.indexOf('--from') + 1]) : 1; // resend from card N
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',').map(Number) : null; // e.g. --only 3,5,14
const T = (th, en) => (lang === 'en' ? en : th);
const to = process.env.OWNER_LINE_USER_ID;

const now = new Date();
const daysAgo = (n) => new Date(now.getTime() - n * 86400000).toISOString();
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`; // fake, never matches a row
const acct = { account_name: 'KBank', last4: '2222' };
const tx = (o) => ({ id: id(1), type: 'expense', amount: 120, description: T('กาแฟ', 'coffee'), categories: { name: T('อาหาร', 'Food') }, from_account: acct, transaction_date: now.toISOString(), ...o });
const ymd = (d) => new Date(new Date(d).getTime() + 7 * 3600000).toISOString().slice(0, 10);

// [name, message] in the order they appear in the chat.
const CARDS = [
  ['1:1 · Saved (typed entry)', chat.savedCard({ t: tx(), lang, status: { name: 'Food', budget: 3000, spent: 1240 } })],
  ['1:1 · Saved, near the budget (voice)', chat.savedCard({ t: tx({ amount: 450, description: T('ชาบู', 'shabu') }), lang, heard: T('ชาบู สี่ร้อยห้าสิบ', 'shabu four hundred fifty'), status: { name: 'Food', budget: 3000, spent: 2790 } })],
  ['1:1 · Saved, over the budget (receipt photo)', chat.savedCard({ t: tx({ amount: 864, description: 'Big C' }), lang, receipt: true, status: { name: 'Food', budget: 3000, spent: 3400 } })],
  ['1:1 · Which category?', chat.whichCategoryCard({ token: 'preview', lang, entry: { amount: 250, description: T('ของขวัญ', 'gift') }, guesses: [{ id: id(2), name: T('ช้อปปิ้ง', 'Shopping') }, { id: id(3), name: T('อื่นๆ', 'Others') }] })],
  ['1:1 · Check before saving (big amount)', chat.confirmCard({ token: 'preview', lang, entry: { amount: 25000, description: T('ค่าเช่า', 'rent'), transactionDate: now.toISOString() }, reason: 'big', categoryName: T('ที่พัก', 'Accommodation') })],
  ['1:1 · Check before saving (date far away)', chat.confirmCard({ token: 'preview', lang, entry: { amount: 320, description: 'Greenleaf Cafe', transactionDate: daysAgo(40) }, reason: 'date', categoryName: T('อาหาร', 'Food') })],
  ["1:1 · Couldn't read it (photo)", chat.couldntReadCard({ lang, kind: 'photo' })],
  ["1:1 · Couldn't read it (voice)", chat.couldntReadCard({ lang, kind: 'voice' })],
  ['1:1 · Found in this message (forwarded chat)', chat.foundCard({ token: 'preview', lang, items: [{ kind: 'payback', direction: 'they_owe_me', person: 'Ann', amount: 180 }, { kind: 'expense', title: T('ข้าวเที่ยง', 'lunch'), amount: 120 }, { kind: 'todo', title: T('ประชุมที่ออฟฟิศ', 'meeting at the office'), date: ymd(daysAgo(-1)) }] })],
  ['1:1 · Welcome (first follow)', chat.welcomeCard({ lang, name: 'QA' })],
  ['1:1 · Summary ("สรุป" / "summary")', chat.summaryCard({ lang, range: T('1–31 ธ.ค.', '1–31 Dec'), spent: 8138, income: 42000, budget: 14000, bills: T('บิลถัดไป: ค่าห้อง ฿8,000 · ส. 5 ธ.ค.', 'Next bill: Room rent ฿8,000 · Sat 5 Dec') })],
  ['Push 21:00 · Day summary', chat.digestCard({ lang, name: 'QA', spent: 540, categories: [{ name: T('อาหาร', 'Food'), amount: 320 }, { name: T('เดินทาง', 'Transport'), amount: 150 }, { name: T('อื่นๆ', 'Others'), amount: 70 }], leftThisCycle: 5862 })],
  ['Push 20:00 · Nudge (nothing logged today)', chat.nudgeCard({ lang, frequent: [{ description: T('กาแฟ', 'coffee'), amount: 60 }, { description: T('ข้าวเที่ยง', 'lunch'), amount: 80 }] })],
  ['Push 00:05 · Logged for you (recurring rule)', chat.loggedCard({ lang, t: tx({ id: id(4), amount: 399, description: T('ค่ามือถือ', 'mobile plan'), categories: { name: T('โทรศัพท์', 'Telecom') } }), rule: { id: id(5) } })],
  ['Push 09:00 · Bill due (pay window open)', chat.billDueCard({ lang, rule: { id: id(6), description: T('ค่าห้อง', 'room rent'), amount: 8000 }, kind: 'due', windowLabel: chat.shortRange(ymd(now), ymd(daysAgo(-4)), lang), daysOverdue: 0 })],
  ['Push 09:00 · Bill overdue', chat.billDueCard({ lang, rule: { id: id(6), description: T('ค่าห้อง', 'room rent'), amount: 8000 }, kind: 'overdue', windowLabel: '', daysOverdue: 2 })],
  ['Push · Category budget alert (entry made in the app)', chat.budgetPushCard({ lang, category: T('อาหาร', 'Food'), spent: 2550, budget: 3000 })],
  ['Push · Event budget alert', chat.eventBudgetCard({ lang, name: T('ทริปเชียงใหม่', 'Chiang Mai trip'), spent: 8400, budget: 10000, level: 'warning' })],
  ['Push · Savings goal reminder', chat.goalCard({ lang, goal: { id: id(7), name: T('ทริปเชียงใหม่', 'Chiang Mai trip'), account_id: null }, monthly: 2000, saved: 6500, target: 20000 })],
  ['Push 07:30 · Morning briefing (opt-in)', chat.briefingCard({ lang, parts: { timed: [{ at: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3)).toISOString(), title: T('ประชุมทีม', 'Team stand-up') }, { at: daysAgo(-0.2), title: T('โทรหาหมอฟัน', 'Call the dentist') }], bills: ['Netflix ฿419'], overdue: [{ title: T('ส่งแบบฟอร์ม', 'Send the form') }], todos: [T('ซื้อของขวัญ', 'Buy a gift'), T('โทรหาแม่', 'Call mum')] } })],
  ['Push 08:00 · Monthly report (cycle start)', chat.reportCard({ lang, report: { label: T('รอบที่แล้ว · 1–30 พ.ย.', 'Last cycle · 1–30 Nov'), net: 21076, savingsRate: 50, categories: [{ name: T('อาหาร', 'Food'), spent: 3400, budget: 3000, pct: 113 }, { name: T('ช้อปปิ้ง', 'Shopping'), spent: 1457, budget: 5000, pct: 29 }, { name: T('ที่พัก', 'Accommodation'), spent: 12000, budget: null, pct: null }] } })],
  ['Push · Reminder (minute job)', reminderCard({ id: id(8), title: T('จ่ายค่าห้อง', 'Pay the room rent'), details: T('โอนเข้าบัญชีเจ้าของห้อง', 'Transfer to the landlord'), importance: 1, repeat: 'monthly', remind_at: now.toISOString() }, { lang })],
  ['1:1 · Reminder: check before setting', require('../services/lineMessagingClient').buildConfirmationFlex({ confirmLabel: require('../services/voice').say('qr.set_reminder', lang), title: T('ตั้งเตือนนี้ไหม', 'Set this reminder?'), rows: [{ label: T('เรื่อง', 'What'), value: T('ประชุม', 'meeting') }, { label: T('เมื่อไร', 'When'), value: T('พรุ่งนี้ 09:00', 'Tomorrow 09:00') }], confirmData: 'action=confirm&token=preview', cancelData: 'action=cancel&token=preview', lang })],
];
const bill = { id: id(9), description: T('ข้าว', 'dinner'), amount: 600, due_date: ymd(daysAgo(-2)) };
const GROUP = [
  ['Group · New bill (+ข้าว 600)', group.billCard({ bill, ownerName: 'Ann', members: [{ name: 'Ann', share: 200, isOwner: true, paid: true }, { name: 'Bo', share: 200, paid: true }, { name: 'Cee', share: 200, paid: false }], lang })],
  ['Group · Someone paid (text)', group.paidText({ payerName: 'Bo', amount: 200, billTitle: bill.description, paidCount: 1, totalCount: 2, lang })],
  ['Group · Fully paid', group.fullyPaidCard({ bill, payers: [{ name: 'Bo', share: 200, position: 1 }, { name: 'Cee', share: 200, position: 2 }], ownerName: 'Ann', days: 2, lang })],
  ['Group · Bill cancelled', group.cancelledCard({ bill, byName: 'Ann', hostName: 'Ann', refunds: [{ name: 'Bo', share: 200 }], lang })],
  ['Group · Reminder digest ("bills", 19:00)', group.reminderCard({ groupId: 'Cpreview', openBills: 2, bills: [{ title: T('ข้าว', 'dinner'), ownerName: 'Ann', owe: 1, toGo: 200, due: T('ครบกำหนดวันนี้', 'Due today'), dueDays: 0 }, { title: 'taxi', ownerName: 'Cee', owe: 1, toGo: 45, due: null, dueDays: 99 }], lang })],
  ['Group · Fastest payers ("rank")', group.leaderboardCard({ groupId: 'Cpreview', period: T('ธันวาคม', 'December'), rows: [{ name: 'Bo', first: 3, second: 1, third: 0 }, { name: 'Cee', first: 1, second: 2, third: 1 }, { name: 'Ann', first: 0, second: 1, third: 2 }], topHostName: 'Ann', billCount: 6, lang })],
  ['Group · Welcome (bot joins a group)', group.welcomeCard({ groupId: 'Cpreview', lang })],
  ['Group · Slip sent (to the bill owner)', group.slipSentCard({ bill, payerName: 'Cee', amount: 200, lang })],
  ['Group · Slip rejected (to the payer)', group.slipRejectedCard({ bill, lang })],
];

// Postbacks -> act=preview (the bot ignores it).
function neuter(node) {
  if (Array.isArray(node)) { node.forEach(neuter); return node; }
  if (node && typeof node === 'object') {
    if (node.type === 'postback' && typeof node.data === 'string') { node.data = 'act=preview'; delete node.displayText; }
    Object.values(node).forEach(neuter);
  }
  return node;
}

(async () => {
  const all = [...CARDS, ...GROUP].filter(([, m]) => m).map((c, i) => [...c, i + 1]).filter(([, , k]) => (only ? only.includes(k) : k >= from));
  const batches = [];
  for (let i = 0; i < all.length; i += 4) batches.push(all.slice(i, i + 4));
  console.log(`${all.length} cards in ${batches.length} pushes (${lang})`);
  if (!dry && !to) { console.error('OWNER_LINE_USER_ID is not set'); process.exit(1); }
  const { pushMessages } = require('../services/lineMessagingClient');
  let n = from;
  for (const b of batches) {
    const header = { type: 'text', text: `${T('ตัวอย่างการ์ด', 'Card gallery')}\n${b.map(([name, , k]) => `${k}. ${name}`).join('\n')}` };
    const messages = [header, ...b.map(([, m]) => neuter(JSON.parse(JSON.stringify(m))))];
    for (const [name, m] of b) if (!m.type || (m.type === 'flex' && !m.altText)) throw new Error(`${name}: not a valid message`);
    if (dry) console.log(header.text);
    else { await pushMessages(to, messages); console.log(`sent ${b.map((x) => x[2]).join(',')}`); }
    n += b.length;
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
