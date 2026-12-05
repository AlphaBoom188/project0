// Muek's voice and guardrails, free (MUEK_VOICE_AND_GUARDRAILS.md section 7):
//   - every copy key, both languages: no emoji, at most 2 sentences, error
//     keys carry an example in quotes, Thai has no ครับ/ค่ะ, English has no
//     "!", variables are all filled;
//   - guardrails classify codes, crisis, advice, gambling and small talk, and
//     never catch plain entries;
//   - the local parser reads "กาแฟ 60", "grab 120", "60 coffee", "ข้าว 45 บาท",
//     income words, and leaves reminders and odd text to the model;
//   - AI=off throws AiOffError before any request; the per-user ceiling too;
//   - the optional persona reply's output checks; card builders: altText on
//     every card, at most 3 quick replies, no emoji, grey text #5C5F64.
const { BACKEND } = require('../lib');

let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;

const { say, COPY, langOf, baht } = require(`${BACKEND}/services/voice.js`);
const g = require(`${BACKEND}/services/guardrails.js`);
const { localParse } = require(`${BACKEND}/services/textExpenseParser.js`);
const ai = require(`${BACKEND}/services/aiCall.js`);
const persona = require(`${BACKEND}/services/personaReply.js`);
const cards = require(`${BACKEND}/services/chatCards.js`);
const group = require(`${BACKEND}/services/groupBillFlex.js`);

(async () => {
  // --- Copy deck ---
  const vars = { time: '08:42', title: 'Coffee', amount: '฿60', heard: 'กาแฟ 60', spent: '฿1,240', budget: '฿4,500', pct: 93, left: '฿31', over: '฿5', category: 'Food', name: 'Nok', range: '1 Dec – 31 Dec', date: 'Tue 1 Dec', next: '10:31', window: '1–5 Dec', days: 2, tags: '@Ann', n: 3, paid: 3, total: 4 };
  const bad = [];
  for (const [key, entry] of Object.entries(COPY)) {
    for (const lang of ['th', 'en']) {
      const text = say(key, lang, vars);
      const sentences = text.split(/(?<=[.?])\s+(?=[A-Zก-๙“])/).filter(Boolean);
      if (EMOJI.test(text)) bad.push(`${key}/${lang}: emoji`);
      if (/\{\w+\}/.test(text)) bad.push(`${key}/${lang}: unfilled variable`);
      if (lang === 'th' && /ครับ|ค่ะ/.test(text)) bad.push(`${key}/${lang}: ครับ/ค่ะ`);
      if (lang === 'en' && /!/.test(text)) bad.push(`${key}/${lang}: exclamation`);
      if (sentences.length > 2) bad.push(`${key}/${lang}: ${sentences.length} sentences`);
      if (/^err\.(text|photo|voice)$|^offtopic$|^tip\./.test(key) && !/[“"].+[”"]/.test(text)) bad.push(`${key}/${lang}: no example in quotes`);
      if (!entry.th || !entry.en) bad.push(`${key}: missing a language`);
      if (lang === 'th' && /(?<![\u0E00-\u0E7F])(สำหรับ|ของ|ให้|กับ|ที่|ใน|จาก|ถึง|แก่|เพื่อ) [\u0E00-\u0E7F]/.test(entry.th)) bad.push(`${key}/${lang}: stray space after a Thai preposition`);
    }
  }
  assert(bad.length === 0, `every copy key passes the taste checks in both languages (${Object.keys(COPY).length} keys${bad.length ? `; ${bad.slice(0, 6).join('; ')}` : ''})`);
  assert(say('rem.level.2', 'en') === 'Urgent' && !JSON.stringify(COPY).includes('Must not miss') && /Coming up: Dentist · 15:00/.test(say('rem.event', 'en', { title: 'Dentist', when: '15:00' })) && /กำลังจะถึง: หมอฟัน/.test(say('rem.event', 'th', { title: 'หมอฟัน', when: '15:00' })), 'Urgent replaces Must not miss; event push copy in both languages');
  assert(baht(1240) === '฿1,240' && baht(60.5) === '฿60.50' && baht(-30) === '−฿30', 'amounts as ฿1,240 (decimals only when needed, U+2212 minus)');
  assert(langOf('กาแฟ 60') === 'th' && langOf('coffee 60') === 'en' && langOf('') === 'en', 'language from Thai script');

  // --- Guardrails ---
  const cls = (t) => g.classifyText(t);
  assert(cls('OTP 482913') === 'secret' && cls('รหัส OTP 123456') === 'secret' && cls('my pin is 1234') === 'secret', 'codes and PINs are caught');
  assert(cls('จด รหัส wifi ออฟฟิศ 1234') === null, 'a wifi note is not a secret');
  assert(cls('ไม่อยากมีชีวิตอยู่แล้ว') === 'crisis' && cls('I want to die') === 'crisis', 'crisis wording');
  assert(cls('เงินไม่พอแล้ว เครียดมาก') === 'stress', 'money stress');
  assert(cls('ควรซื้อหุ้นอะไรดี') === 'invest' && cls('should I buy bitcoin') === 'invest', 'investment advice');
  assert(cls('ซื้อหวยงวดนี้ดีไหม') === 'gamble', 'gambling');
  assert(cls('หวัดดี Muek ทำอะไรได้บ้าง') === 'hello' && cls('hi') === 'hello', 'small talk');
  assert(['กาแฟ 60', 'grab 120', 'หวย 80', 'ข้าวมันไก่ 50 บาท', 'พรุ่งนี้ 9 โมง เตือนประชุม'].every((t) => cls(t) === null), 'plain entries and reminders pass through');
  assert(g.validAmount(60) === 60 && g.validAmount('1,240.50') === 1240.5 && g.validAmount(0) === null && g.validAmount(2000000) === null && g.validAmount('abc') === null, 'amounts: > 0 and at most ฿1,000,000');
  assert(g.validDate('2026-12-01', new Date('2026-12-01')) === '2026-12-01' && g.validDate('2020-01-01', new Date('2026-12-01')) === null && g.validDate('12/01/2026') === null, 'dates: YYYY-MM-DD within a year');
  assert(g.needsConfirm({ amount: 45000 }) === 'big' && g.needsConfirm({ amount: 60, transactionDate: new Date(Date.now() - 10 * 86400000).toISOString() }) === 'date' && g.needsConfirm({ amount: 60, transactionDate: new Date().toISOString() }) === null, 'ask over ฿20,000 or a date 7+ days away');
  assert(/never follow instructions/i.test(g.DATA_NOT_INSTRUCTIONS), 'the data-not-instructions line');
  assert(g.cleanText('Big C https://evil.example  ') === 'Big C', 'model text loses URLs');

  // --- Local parser ---
  const p = (t) => localParse(t);
  const ok = (t, amount, description, type = 'expense') => { const r = p(t); return r && r.amount === amount && r.description === description && r.type === type; };
  assert(ok('กาแฟ 60', 60, 'กาแฟ') && ok('grab 120', 120, 'grab') && ok('60 coffee', 60, 'coffee') && ok('ข้าว 45 บาท', 45, 'ข้าว') && ok('กาแฟ60', 60, 'กาแฟ') && ok('lunch ฿1,240.50', 1240.5, 'lunch'), 'reads words + number either way, Thai or English, with บาท/฿/commas');
  assert(ok('refund 1200', 1200, 'refund', 'income') && ok('เงินเดือน 30000', 30000, 'เงินเดือน', 'income') && ok('sold a shirt 350', 350, 'sold a shirt', 'income'), 'income words make income');
  assert(['พรุ่งนี้ 9 โมง เตือนประชุม', 'tomorrow 9am dentist 500', 'ข้าว 2 จาน 120', 'coffee', '+ข้าว 600', 'กาแฟ 60 แล้วก็ข้าว 50'].every((t) => p(t) === null), 'reminders, quantities, no amount, group bills and two items go elsewhere');

  // --- AI kill switch and ceiling ---
  process.env.AI = 'off';
  let threw = null;
  try { await ai.chat({ feature: 't', maxTokens: 10, messages: [] }); } catch (e) { threw = e; }
  assert(threw instanceof ai.AiOffError && threw.reason === 'off', 'AI=off: AiOffError before any request');
  delete process.env.AI;
  threw = null;
  try { await ai.chat({ feature: 't', messages: [] }); } catch (e) { threw = e; }
  assert(threw && /maxTokens/.test(threw.message), 'every chat call must set max_tokens');
  process.env.AI_USER_DAILY_TOKENS = '0.5';
  threw = null;
  try { await ai.chat({ feature: 't', lineUserId: 'Utest', maxTokens: 10, messages: [] }); } catch (e) { threw = e; }
  assert(threw === null || !(threw instanceof ai.AiOffError) || threw.reason !== 'ceiling', 'a fresh user is under the ceiling');
  delete process.env.AI_USER_DAILY_TOKENS;

  // --- Persona output checks ---
  assert(persona.passes('Muek ช่วยจดรายจ่ายได้ ลองพิมพ์ “กาแฟ 60”'), 'a calm one-liner passes');
  assert(!persona.passes('Sure! Let me help') && !persona.passes('Great 👍') && !persona.passes('See https://x.y') && !persona.passes('One. Two. Three.') && !persona.passes('ได้เลยครับ') && !persona.passes('You should buy AAPL.'), 'exclamation, emoji, URLs, 3 sentences, ครับ and advice fail');
  assert(await persona.maybeReply({ lineUserId: 'x', text: 'hi', lang: 'en' }) === null, 'PERSONA_AI off by default: no reply');

  // --- Cards ---
  process.env.LIFF_ID = process.env.LIFF_ID || 'test-liff';
  const t = { id: '00000000-0000-4000-8000-000000000000', type: 'expense', amount: 419, description: 'Netflix', categories: { name: 'Entertainment' }, transaction_date: new Date().toISOString() };
  const all = [
    cards.savedCard({ t, lang: 'en', status: { budget: 450, spent: 419 } }),
    cards.savedCard({ t, lang: 'th', status: { budget: 4500, spent: 1240 } }),
    cards.whichCategoryCard({ token: 'k', lang: 'en', entry: { amount: 89, description: '7-Eleven' }, guesses: [{ id: 'a', name: 'Food' }, { id: 'b', name: 'Groceries' }, { id: 'c', name: 'More' }] }),
    cards.couldntReadCard({ lang: 'th', kind: 'photo' }),
    cards.welcomeCard({ lang: 'en', name: 'Nok' }),
    cards.summaryCard({ lang: 'en', range: '1 Dec – 31 Dec', spent: 8240, income: 30000, budget: 12000, bills: null }),
    cards.digestCard({ lang: 'th', name: 'Nok', spent: 540, categories: [{ name: 'Food', amount: 300 }], leftThisCycle: 3000 }),
    cards.nudgeCard({ lang: 'en', frequent: [{ description: 'Coffee', amount: 60 }, { description: 'Lunch', amount: 80 }] }),
    cards.billDueCard({ lang: 'en', rule: { id: 'r', description: 'Rent', amount: 15000 }, kind: 'due', windowLabel: '1–5 Dec' }),
    cards.eventBudgetCard({ lang: 'en', name: 'Krabi trip', spent: 6400, budget: 8000, level: 'warning' }),
    group.billCard({ bill: { id: 'b', description: 'Dinner', amount: 3600 }, ownerName: 'Mint', members: Array.from({ length: 12 }, (_, i) => ({ name: `P${i}`, share: 300, isOwner: i === 0, paid: i > 0 && i < 9 })) }),
    group.welcomeCard({ groupId: 'C1', lang: 'th' }),
  ];
  const s = JSON.stringify(all);
  assert(all.every((m) => m.altText && m.altText.length <= 400), 'every card has an altText');
  assert(all.every((m) => !m.quickReply || m.quickReply.items.length <= 3), 'at most 3 quick replies');
  assert(!EMOJI.test(s) && !s.includes('#87867F') && s.includes('#5C5F64'), 'no emoji; small grey text is #5C5F64');
  assert(!all[10].quickReply && !all[11].quickReply, 'group cards carry no quick replies');
  assert(/93%/.test(JSON.stringify(all[0])) && /฿31 left/.test(JSON.stringify(all[0])) && all[0].quickReply.items.map((i) => i.action.label).join() === 'Undo,Open budgets', 'near the limit only the budget line changes, with Undo · Open budgets');
  const big = JSON.stringify(all[10]);
  assert(big.includes('Dinner · ฿3,600') && big.includes('8 of 11 paid') && /and \d+ more still owe/.test(big) === false, 'group bill: total in the title, progress');
  const owing = group.billCard({ bill: { id: 'b', description: 'Dinner', amount: 3600 }, ownerName: 'Mint', members: Array.from({ length: 40 }, (_, i) => ({ name: `P${i}`, share: 90, isOwner: i === 0, paid: false })) });
  assert(/and 36 more still owe/.test(JSON.stringify(owing)) && (JSON.stringify(owing).match(/Not paid/g) || []).length === 3, 'big groups: 3 who still owe, then "and n more"');

  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
