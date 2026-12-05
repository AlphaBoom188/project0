// LINE card review fixes (owner 2026-12-05): Thai line breaks, short context
// lines, the briefing / report / rank / found cards, the reminder button label.
// Pure builders, no server, no database.
const { BACKEND } = require('../lib');

let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };

process.env.LIFF_ID = process.env.LIFF_ID || 'test-liff';
const lc = require(`${BACKEND}/services/lineCards.js`);
const cards = require(`${BACKEND}/services/chatCards.js`);
const group = require(`${BACKEND}/services/groupBillFlex.js`);
const { buildConfirmationFlex } = require(`${BACKEND}/services/lineMessagingClient.js`);

const ZW = '\u200B';
const texts = (node, out = []) => {
  if (Array.isArray(node)) node.forEach((n) => texts(n, out));
  else if (node && typeof node === 'object') { if (node.type === 'text' && typeof node.text === 'string') out.push(node.text); Object.values(node).forEach((v) => texts(v, out)); }
  return out;
};
const find = (node, pred, out = []) => {
  if (Array.isArray(node)) node.forEach((n) => find(n, pred, out));
  else if (node && typeof node === 'object') { if (pred(node)) out.push(node); Object.values(node).forEach((v) => find(v, pred, out)); }
  return out;
};

// --- thaiBreaks ---
{
  const seg = new Intl.Segmenter('th', { granularity: 'word' });
  const line = 'ใครที่จ่ายไปแล้ว รับเงินคืนจากคุณแอนได้เลยนะ';
  const out = lc.thaiBreaks(line);
  const words = [...seg.segment(line)].filter((x) => x.isWordLike).map((x) => x.segment);
  assert(out.replace(new RegExp(ZW, 'g'), '') === line, 'thaiBreaks only adds U+200B');
  const parts = out.split(ZW).join(' ').split(' ').filter(Boolean);
  assert(parts.join('') === words.join('') && out.split(ZW).length - 1 >= words.length - 4, 'break points sit at word boundaries (segmenter words)');
  const inWord = words.every((w) => !w.includes(ZW));
  assert(inWord && !/[\u0E00-\u0E7F]\u200B[^\u0E00-\u0E7F]|[^\u0E00-\u0E7F]\u200B[\u0E00-\u0E7F]/.test(out), 'no break inside a word or next to non-Thai');
  const mixed = 'ค่าข้าว ฿1,200 กับ Ann เวลา 17:08 วันที่ 5 ธ.ค. Big C 864';
  const m = lc.thaiBreaks(mixed);
  assert(/฿1,200/.test(m) && m.includes('Ann') && m.includes('17:08') && m.includes('5 ธ.ค.') && m.includes('Big C 864') && !/\u200B(?=[\d฿A-Za-z])|(?<=[\d฿A-Za-z.])\u200B/.test(m), 'amounts, names, times, dates untouched');
  assert(lc.thaiBreaks('Pay my share · PromptPay') === 'Pay my share · PromptPay', 'English unchanged');
  assert(lc.thaiBreaks(out) === out && lc.thaiBreaks('') === '', 'idempotent; empty ok');
  const node = lc.text(line);
  assert(node.text === out, 'text() applies it to text nodes');
  const msg = cards.couldntReadCard({ lang: 'th', kind: 'photo' });
  assert(!msg.altText.includes(ZW) && !JSON.stringify(msg.quickReply).includes(ZW), 'altText and quick replies carry no break characters');
}

// --- Contexts: short, one line ---
{
  const t = { id: '00000000-0000-4000-8000-000000000000', type: 'expense', amount: 864, description: 'Big C', categories: { name: 'Food' }, transaction_date: new Date().toISOString() };
  const ctx = (m) => m.contents.body.contents[0].contents[1].contents[0];
  for (const lang of ['th', 'en']) {
    const c = ctx(cards.savedCard({ t, lang, receipt: true })).text.replace(/\u200B/g, '');
    assert(/^(ใบเสร็จ|Receipt) · \d\d:\d\d$/.test(c) && !c.includes('บันทึกแล้ว') && !c.includes('Saved'), `saved receipt context (${lang}): "${c}"`);
    const due = cards.billDueCard({ lang, rule: { id: 'r', description: 'Rent', amount: 8000 }, kind: 'due', windowLabel: '1–5 Dec' });
    const dc = ctx(due).text.replace(/\u200B/g, '');
    assert(dc === (lang === 'th' ? 'ครบกำหนดวันนี้' : 'Due today') && texts(due).join('|').replace(/\u200B/g, '').includes(lang === 'th' ? 'ช่วงจ่าย' : 'Pay window'), `bill due context is short, window in the body (${lang})`);
    const all = [
      cards.savedCard({ t, lang }), cards.loggedCard({ lang, t, rule: { id: 'r' } }), due,
      cards.billDueCard({ lang, rule: { id: 'r', description: 'Rent', amount: 8000 }, kind: 'overdue', daysOverdue: 12 }),
      cards.digestCard({ lang, name: 'Nok', spent: 540, categories: [], leftThisCycle: 1 }),
    ];
    // Width as rendered: Thai vowel and tone marks (U+0E31, U+0E34-0E3A, U+0E47-0E4E) take no width.
    const width = (str) => str.replace(/[\u200B\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, '').length;
    assert(all.every((m) => ctx(m).wrap === false && width(ctx(m).text) <= 22), `every amount-card context line is short and never wraps (${lang}: ${all.map((m) => width(ctx(m).text)).join(',')})`);
  }
  assert(!texts(cards.digestCard({ lang: 'th', name: 'Nok', spent: 540, categories: [], leftThisCycle: 1 })).join('|').includes('Nok'), 'day summary: no name on the top line');
}

// --- Briefing ---
{
  const at = (h) => new Date(Date.UTC(2026, 11, 5, h - 7)).toISOString();
  const parts = { timed: [{ at: at(9), title: 'Stand-up' }, { at: at(11), title: 'Dentist' }, { at: at(14), title: 'Call Bo' }, { at: at(16), title: 'Gym' }, { at: at(18), title: 'Dinner' }], allDay: ['Holiday'], overdue: [{ title: 'x' }], todos: ['a', 'b'], bills: ['Netflix ฿419'] };
  const j = (m) => texts(m).map((s) => s.replace(/\u200B/g, ''));
  let m = cards.briefingCard({ lang: 'en', parts });
  let t = j(m);
  assert(t.includes('All day · Holiday') && t.includes('09:00 · Stand-up') && t.includes('11:00 · Dentist') && !t.some((s) => s.includes('Call Bo')) && t.includes('+3 more'), 'briefing lists 3 items then "+n more"');
  assert(t.includes('6 today') && !t.includes('Bills today'), 'header count = items the card refers to (no room for count rows)');
  m = cards.briefingCard({ lang: 'th', parts: { ...parts, timed: [{ at: at(9), title: 'ประชุม' }], allDay: [] } });
  t = j(m);
  assert(t.includes('09:00 · ประชุม') && t.includes('วันนี้ 5 รายการ') && t.includes('บิลวันนี้') && t.includes('ยังค้างอยู่'), 'Thai: items, then count rows while space remains; header counts all shown (1 + 1 + 1 + 2 = 5)');
  m = cards.briefingCard({ lang: 'en', parts: { timed: [], allDay: [], overdue: [], todos: ['a', 'b'], bills: [] } });
  assert(j(m).includes('2 today') && j(m).includes('To-dos'), 'only to-dos: counted and shown');
}

// --- Monthly report ---
{
  const report = { label: 'Last cycle', net: 21076, savingsRate: 50, categories: [{ name: 'Food and everything else you could think of', spent: 3400, budget: 3000, pct: 113 }, { name: 'Shopping', spent: 1457, budget: 5000, pct: 29 }, { name: 'Rent', spent: 12000, budget: null, pct: null }] };
  for (const lang of ['th', 'en']) {
    const m = cards.reportCard({ lang, report });
    const rows = find(m.contents.body, (n) => n.type === 'box' && n.layout === 'horizontal' && n.contents.length === 2 && n.contents.every((c) => c.type === 'text')).filter((r) => r.contents[0].flex === 3);
    const t = texts(m).map((s) => s.replace(/\u200B/g, ''));
    assert(rows.length === 3 && rows.every((r) => r.contents[1].wrap === false), `report rows never wrap (${lang})`);
    assert(t.includes(lang === 'th' ? 'เกิน ฿400' : 'Over by ฿400') && t.includes(lang === 'th' ? '฿1,457 จาก ฿5,000' : '฿1,457 of ฿5,000'), `report: over amount and "x of y" (${lang})`);
    const over = rows[0].contents[1];
    const ofRow = rows.find((r) => /1,457/.test(r.contents[1].text)).contents[1];
    assert(over.color === lc.C.down && ofRow.size === 'xs' && ofRow.color !== lc.C.down, `report: over in red, others smaller (${lang})`);
  }
}

// --- Rank chips ---
{
  const m = group.leaderboardCard({ groupId: 'C', period: 'December', rows: [{ name: 'Bo', first: 3, second: 1, third: 0 }, { name: 'Cee', first: 1, second: 2, third: 1 }], topHostName: 'Ann', billCount: 6 });
  const chips = find(m.contents.body, (n) => n.type === 'text' && /^\d×\d$/.test(n.text));
  assert(chips.length === 6 && chips.every((c) => c.wrap === false), 'rank: three chips per person, never wrapping');
  assert(texts(m).filter((s) => /^\d×\d$/.test(s)).slice(0, 3).join() === '1×3,2×1,3×0' && !JSON.stringify(m).includes('1 ×3'), 'rank chip counts are 1st/2nd/3rd');
}

// --- Found in this message: type label ---
{
  const m = cards.foundCard({ token: 't', lang: 'en', items: [{ kind: 'payback', direction: 'they_owe_me', person: 'Ann', amount: 180 }, { kind: 'expense', title: 'lunch', amount: 120 }, { kind: 'todo', title: 'meeting', date: '2026-12-06' }] });
  const t = texts(m);
  assert(['Payback', 'Expense', 'To-do'].every((l) => t.includes(l)), 'found card: a type label per row (en)');
  const th = texts(cards.foundCard({ token: 't', lang: 'th', items: [{ kind: 'payback', direction: 'they_owe_me', person: 'Ann', amount: 180 }, { kind: 'expense', title: 'ข้าว', amount: 120 }] })).map((s) => s.replace(/\u200B/g, ''));
  assert(th.includes('คืนเงิน') && th.includes('รายจ่าย'), 'found card: type labels (th)');
}

// --- Goal card, welcome, reminder confirm button ---
{
  const g = cards.goalCard({ lang: 'th', goal: { id: 'g', name: 'ทริปเชียงใหม่', account_id: null }, monthly: 2000, saved: 6500, target: 20000 });
  const t = texts(g).map((s) => s.replace(/\u200B/g, ''));
  assert(t.includes('เก็บ ฿2,000 สำหรับทริปเชียงใหม่') && t.includes('฿6,500 จาก ฿20,000'), 'goal card (th): title and progress');
  assert(texts(cards.welcomeCard({ lang: 'th', name: 'Bo' })).map((s) => s.replace(/\u200B/g, '')).includes('หวัดดี Bo · Muek เอง'), 'welcome title (th)');
  for (const lang of ['th', 'en']) {
    const c = buildConfirmationFlex({ title: 'x', rows: [], confirmData: 'a', cancelData: 'b', lang, confirmLabel: lang === 'th' ? 'ตั้งเตือน' : 'Set reminder' });
    const btn = find(c, (n) => n.type === 'button')[0];
    assert(btn.action.label === (lang === 'th' ? 'ตั้งเตือน' : 'Set reminder'), `reminder check card button label (${lang})`);
  }
  assert(find(buildConfirmationFlex({ title: 'x', rows: [], confirmData: 'a', cancelData: 'b', lang: 'en' }), (n) => n.type === 'button')[0].action.label === 'Save', 'other confirm cards keep Save');
}

// --- Names are never split ---
{
  const name = 'สมชายใจดี';
  const bill = { id: 'b1', description: 'ค่าข้าว', amount: 400 };
  const w = texts(cards.welcomeCard({ lang: 'th', name }));
  assert(w.some((t) => t.includes(name)) && !w.some((t) => t.includes(ZW) && t.includes('สม')), 'welcome: a Thai display name stays unbroken');
  const f = texts(group.fullyPaidCard({ bill, ownerName: name, payers: [{ name, share: 200, position: 1 }, { name: 'ศรีสุดา', share: 200, position: 2 }], days: 2, lang: 'th' }));
  assert(f.some((t) => t.includes(name)) && f.filter((t) => t.includes('สมชาย')).every((t) => !t.includes(ZW)), 'fully paid: owner name stays unbroken');
  assert(f.includes('ศรีสุดา') || f.every((t) => !/ศรี\u200B/.test(t)), 'fully paid: avatar/payer names unbroken');
  const cap2 = lc.text('a'.repeat(1990) + 'กินข้าวกับเพื่อนที่ทำงาน');
  assert(cap2.text.length <= 2000, 'text cap applies after breaks');
}


// --- Rows keep words whole (owner 2026-12-05, second review) ---
{
  const rows = (m) => find(m, (n) => n.type === 'box' && n.layout === 'horizontal' && n.contents.length === 2 && n.contents.every((c) => c.type === 'text'));
  for (const lang of ['en', 'th']) {
    const conf = cards.confirmCard({ token: 'x', lang, entry: { amount: 25000, description: 'rent', transactionDate: new Date().toISOString() }, reason: 'big', categoryName: lang === 'en' ? 'Accommodation' : 'ที่พัก' });
    const cat = rows(conf).find((r) => r.contents[0].text.replace(/\u200B/g, '') === (lang === 'en' ? 'Category' : 'หมวด'));
    assert(cat && cat.contents[1].flex > cat.contents[0].flex && cat.contents[1].wrap !== false, `confirm Category row gives the value the room (${lang})`);
    const rep = cards.reportCard({ lang, report: { label: 'L', net: 100, savingsRate: 10, categories: [{ name: 'Accommodation', spent: 12000, budget: 11600, pct: 103 }, { name: 'Shopping', spent: 1457, budget: 5000, pct: 29 }] } });
    const rr = rows(rep).filter((r) => r.contents[0].flex);
    assert(rr.length >= 2 && rr.every((r) => r.contents[0].wrap === true && r.contents[0].flex >= r.contents[1].flex), `report category names wrap on words, not cut (${lang})`);
    const br = cards.briefingCard({ lang, parts: { timed: [], todos: ['a'], bills: ['Netflix'] } });
    assert(texts(br).some((x) => x.replace(/\u200B/g, '') === (lang === 'en' ? 'Bills today' : 'บิลวันนี้')), `briefing bills label is short (${lang})`);
    const logged = cards.loggedCard({ lang, t: { id: 'a', type: 'expense', amount: 399, description: 'plan', categories: { name: 'Telecom' }, transaction_date: new Date().toISOString() }, rule: { id: 'r' } });
    const lc0 = texts(logged)[0].replace(/\u200B/g, '');
    assert(lc0.length <= 18, `logged context fits next to the amount (${lang}): "${lc0}"`);
  }
}

process.exit(failures ? 1 : 0);
