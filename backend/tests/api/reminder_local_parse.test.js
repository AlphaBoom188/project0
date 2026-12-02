// Local reminder parser (services/reminderParser.localReminder): common Thai
// and English phrases are read in code with no model call. Pure: no DB, no HTTP.
const { BACKEND } = require('../lib');

// Stub aiCall before the parser loads it, to count model calls.
let chatCalls = 0;
const aiPath = require.resolve(`${BACKEND}/services/aiCall.js`);
require.cache[aiPath] = {
  id: aiPath, filename: aiPath, loaded: true,
  exports: {
    async chat() { chatCalls += 1; return { choices: [{ message: { content: '{"is_reminder":false,"title":null}' } }] }; },
    parseJson(c) { try { return JSON.parse(c.choices[0].message.content); } catch { return null; } },
  },
};
const { localReminder, parseReminderText } = require(`${BACKEND}/services/reminderParser`);

// Wednesday 2026-12-02 10:00 Bangkok.
const NOW = new Date('2026-12-02T03:00:00Z');
let failed = 0;
let passed = 0;
const ok = (cond, name, detail = '') => {
  if (cond) { passed += 1; console.log(`PASS: ${name}`); } else { failed += 1; console.log(`FAIL: ${name} ${detail}`); }
};

const hits = [
  ['พรุ่งนี้ 9 โมง เตือนประชุม', { title: 'ประชุม', date: '2026-12-03', time: '09:00', repeat: 'none' }],
  ['เตือน พรุ่งนี้ 9 โมง ส่งงาน', { title: 'ส่งงาน', date: '2026-12-03', time: '09:00' }],
  ['พรุ่งนี้9โมงเตือนประชุม', { title: 'ประชุม', date: '2026-12-03', time: '09:00' }],
  ['วันนี้ บ่าย 2 โทรหาแม่', { title: 'โทรหาแม่', date: '2026-12-02', time: '14:00' }],
  ['มะรืน 10:30 ไปธนาคาร', { title: 'ไปธนาคาร', date: '2026-12-04', time: '10:30' }],
  ['ทุกวันที่ 5 จ่ายค่าบัตร', { title: 'จ่ายค่าบัตร', date: '2026-12-05', time: '09:00', repeat: 'monthly' }],
  ['ทุกวันที่ 1 จ่ายค่าเช่า', { title: 'จ่ายค่าเช่า', date: '2027-01-01', time: '09:00', repeat: 'monthly' }],
  ['ทุกวัน 8 โมง กินยา', { title: 'กินยา', date: null, time: '08:00', repeat: 'daily' }],
  ['ทุกวันจันทร์ 9 โมงเช้า ประชุมทีม', { title: 'ประชุมทีม', date: '2026-12-07', time: '09:00', repeat: 'weekly' }],
  ['อีก 30 นาที เตือนเอาผ้าออก', { title: 'เอาผ้าออก', date: '2026-12-02', time: '10:30' }],
  ['อีก 2 ชั่วโมง โทรกลับลูกค้า', { title: 'โทรกลับลูกค้า', date: '2026-12-02', time: '12:00' }],
  ['4 โมงเย็น เตือนรับลูก', { title: 'รับลูก', date: null, time: '16:00' }],
  ['1 ทุ่ม เตือนรดน้ำต้นไม้', { title: 'รดน้ำต้นไม้', time: '19:00' }],
  ['3 ทุ่ม เตือนปิดแก๊ส', { title: 'ปิดแก๊ส', time: '21:00' }],
  ['พรุ่งนี้ ตี 5 เตือนวิ่ง', { title: 'วิ่ง', date: '2026-12-03', time: '05:00' }],
  ['พรุ่งนี้ เที่ยง กินข้าวกับแม่', { title: 'กินข้าวกับแม่', date: '2026-12-03', time: '12:00' }],
  ['พรุ่งนี้ 9 โมง เตือนประชุม สำคัญ', { title: 'ประชุม', importance: 1 }],
  ['ห้ามลืม พรุ่งนี้ 8 โมง จ่ายภาษี', { title: 'จ่ายภาษี', importance: 2, time: '08:00' }],
  ['remind me tomorrow 9am meeting', { title: 'meeting', date: '2026-12-03', time: '09:00' }],
  ['remind me at 3pm to call mom', { title: 'call mom', date: null, time: '15:00' }],
  ['tomorrow 14:00 dentist reminder', { title: 'dentist', date: '2026-12-03', time: '14:00' }],
  ['every monday 9am standup', { title: 'standup', date: '2026-12-07', time: '09:00', repeat: 'weekly' }],
  ['in 30 minutes check oven', { title: 'check oven', date: '2026-12-02', time: '10:30' }],
  ['remind me every 5th to pay rent', { title: 'pay rent', date: '2026-12-05', time: '09:00', repeat: 'monthly' }],
  ['todo buy milk', { title: 'buy milk', date: null, time: null, repeat: 'none' }],
  ['ต้องทำ ซื้อนม', { title: 'ซื้อนม', date: null, time: null }],
];
for (const [text, want] of hits) {
  const got = localReminder(text, NOW);
  const bad = !got ? 'null' : Object.keys(want).filter((k) => got[k] !== want[k]).map((k) => `${k}=${JSON.stringify(got[k])}`).join(' ');
  ok(got && got.is_reminder && !bad, `local: "${text}"`, bad);
}

const misses = [
  'นัดกินข้าว 300', // an expense
  'กาแฟ 60',
  'เตือนด้วย', // no title
  'เตือนจ่ายค่าไฟ', // no time: the model decides
  'remind me tomorrow', // no title
  'remind me something later',
  'remind me next friday to call bob', // weekday words are left to the model
  'พรุ่งนี้ 4 โมง ประชุม', // bare 4 โมง: 04:00, 10:00 or 16:00
  'วันนี้ ประชุม', // today with no time
  'วันนี้ 8 โมง ประชุม', // already past at 10:00
  'พรุ่งนี้ 9 โมง และ 3 ทุ่ม เตือนกินยา', // two times
  'ทุกวัน พรุ่งนี้ 9 โมง กินยา', // repeat and a day word
];
for (const text of misses) ok(localReminder(text, NOW) === null, `null: "${text}"`, JSON.stringify(localReminder(text, NOW)));

(async () => {
  chatCalls = 0;
  const r = await parseReminderText('พรุ่งนี้ 9 โมง เตือนประชุม', NOW);
  ok(chatCalls === 0, 'local hit makes zero model calls', `calls=${chatCalls}`);
  ok(r.isReminder && r.title === 'ประชุม' && r.remindAt && r.remindAt.toISOString() === '2026-12-03T02:00:00.000Z', 'local hit -> 09:00 Bangkok tomorrow', JSON.stringify(r));
  const t = await parseReminderText('todo buy milk', NOW);
  ok(chatCalls === 0 && t.isReminder && t.remindAt === null && t.repeat === 'none', 'to-do -> no time, no model call', JSON.stringify(t));
  const mo = await parseReminderText('ทุกวันที่ 5 จ่ายค่าบัตร', NOW);
  ok(mo.repeat === 'monthly' && mo.remindAt.toISOString() === '2026-12-05T02:00:00.000Z', 'monthly -> 5 Dec 09:00 Bangkok', JSON.stringify(mo));
  await parseReminderText('เตือนจ่ายค่าไฟ', NOW);
  ok(chatCalls === 1, 'unclear text goes to the model once', `calls=${chatCalls}`);
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
