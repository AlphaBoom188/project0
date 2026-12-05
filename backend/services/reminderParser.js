// Free text ("พรุ่งนี้ 9 โมง เตือนประชุม", "remind me to pay rent every month
// on the 1st") -> a candidate reminder, with gpt-4o-mini. The model only
// extracts fields; reminderMath turns date + time into an instant (Bangkok).
const { getBangkokYmd, bangkokParts } = require('./bangkokDay');
const m = require('./reminderMath');

const { chat, parseJson } = require('./aiCall');
const { DATA_NOT_INSTRUCTIONS } = require('./guardrails');
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Messages that look like a reminder or to-do. Anything else goes to the
// expense parser as before ("กาแฟ 120" must never become a reminder).
const REMINDER_HINT = /(เตือน|อย่าลืม|นัด|ต้องทำ|remind|reminder|don'?t forget|to-?do\b|todo\b)/i;
const looksLikeReminder = (text) => REMINDER_HINT.test(text);

function buildPrompt(text, now) {
  const ymd = getBangkokYmd(now);
  const weekday = WEEKDAYS[new Date(`${ymd}T00:00:00Z`).getUTCDay()];
  const hm = new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(11, 16);
  return `You turn chat messages into reminders for a Thai personal assistant. Now is ${weekday} ${ymd} ${hm} (Asia/Bangkok).
Message: "${text}"
Return ONLY a JSON object:
"is_reminder" (boolean: true if the person wants to be reminded of something or wants a to-do item),
"title" (string: what to remind about, short, without the time words, or null. Use the SAME language as the message: an English message gets an English title, a Thai message a Thai title. Never translate),
"date" ("YYYY-MM-DD" or null: resolve words like today/พรุ่งนี้/มะรืน/วันจันทร์หน้า/next Friday from now. For a repeating reminder, the date of its FIRST occurrence: "every 5th"/"ทุกวันที่ 5" = the next 5th of a month, "every Monday" = the next Monday),
"time" ("HH:MM" 24-hour or null: 9 โมง/9 โมงเช้า=09:00, เที่ยง=12:00, บ่าย 2=14:00, 4 โมงเย็น=16:00, 1 ทุ่ม=19:00, 3 ทุ่ม=21:00, ตี 5=05:00; "in 30 minutes"/"อีก 2 ชั่วโมง" = now plus that),
"repeat" (one of none, daily, weekdays, weekly, monthly),
"importance" (0 normal, 1 if they say important/สำคัญ, 2 if urgent/must not miss/ห้ามพลาด/ห้ามลืม),
"category" (one of work, finance, health, client, order, other, or null).
No time and no date means a to-do without a time.`;
}

// -> { isReminder, title, remindAt (Date|null), repeat, importance, category }
async function parseReminderText(text, now = new Date()) {
  const local = localReminder(text, now);
  if (local) return interpret(local, now); // common phrases need no model call
  const completion = await chat({ feature: 'reminder_parse', maxTokens: 200, messages: [{ role: 'system', content: DATA_NOT_INSTRUCTIONS }, { role: 'user', content: buildPrompt(text, now) }] });
  const x = parseJson(completion) || {};
  return interpret(x, now);
}

// Model output -> safe values (also used by tests with canned output).
function interpret(x, now) {
  const title = typeof x.title === 'string' ? x.title.trim().slice(0, 200) : '';
  const repeat = m.REPEATS.includes(x.repeat) ? x.repeat : 'none';
  let remindAt = m.resolveRemindAt({ date: x.date || null, time: x.time || null }, now);
  // A repeat with no time starts at the next 09:00.
  if (!remindAt && repeat !== 'none') remindAt = m.resolveRemindAt({ time: '09:00' }, now);
  return {
    isReminder: Boolean(x.is_reminder) && !!title,
    title,
    remindAt,
    repeat,
    importance: [0, 1, 2].includes(Number(x.importance)) ? Number(x.importance) : 0,
    category: m.CATEGORIES.includes(x.category) ? x.category : null,
  };
}

// ---- Local parser (MUEK_VOICE_AND_GUARDRAILS.md 10: code before model) ----
// Common Thai and English phrases -> the same object the model returns, or
// null whenever anything is unclear (then the model reads it). Never guesses:
// leftover digits or time words in the title mean "not sure".
const TH_DAYS = { 'อาทิตย์': 0, 'จันทร์': 1, 'อังคาร': 2, 'พุธ': 3, 'พฤหัส': 4, 'พฤหัสบดี': 4, 'ศุกร์': 5, 'เสาร์': 6 };
const EN_DAYS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
const pad = (n) => String(n).padStart(2, '0');
const DAY_MS = 86400000;
const BKK_MS = 7 * 3600000;
// Bangkok wall clock (y, mo 0-based, d, h, mi) -> instant; Date.UTC rolls over.
const bkk = (y, mo, d, h = 0, mi = 0) => new Date(Date.UTC(y, mo, d, h, mi) - BKK_MS);
const ymdOf = (date) => getBangkokYmd(date);
const hmOf = (date) => new Date(date.getTime() + BKK_MS).toISOString().slice(11, 16);

// Leftovers that mean the message held a time or date we did not understand.
const TH_LEFTOVER = /\d|โมง|ทุ่ม|บ่าย|เช้า|เย็น|เที่ยง|พรุ่งนี้|มะรืน|วันนี้|วัน(?:จันทร์|อังคาร|พุธ|พฤหัส|ศุกร์|เสาร์|อาทิตย์)|สัปดาห์|อาทิตย์หน้า|เดือน|ทุก|นาที|ชั่วโมง|ชม\.|ปี|หน้า|ตี/;
const EN_LEFTOVER = /\d|\b(?:today|tomorrow|tonight|morning|afternoon|evening|night|noon|midnight|next|every|daily|weekly|monthly|weekdays?|weekend|week|month|year|minutes?|mins?|hours?|hrs?|am|pm|o'?clock|later|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|(?:sun|mon|tues|wednes|thurs|fri|satur)days?)\b/i;

// Each time rule: regex -> [hour, minute] or null (= ambiguous, give up).
const half = (x) => (x ? 30 : 0);
const TIME_RULES = [
  [/(?<![\d:])(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/i, (x) => {
    const h = Number(x[1]); const mi = Number(x[2] || 0);
    if (h < 1 || h > 12) return null;
    return [(h % 12) + (/^p/i.test(x[3]) ? 12 : 0), mi];
  }],
  [/(?<![\d:.])(\d{1,2})(?::(\d{2})|\.(\d{2})(?=\s*(?:น\.|นาฬิกา)))(?:\s*(?:น\.|นาฬิกา))?(?![\d:])/, (x) => [Number(x[1]), Number(x[2] || x[3])]],
  [/เที่ยงคืน/, () => [0, 0]],
  [/เที่ยง(?:วัน)?(ครึ่ง)?/, (x) => [12, half(x[1])]],
  [/\bnoon\b/i, () => [12, 0]],
  [/บ่าย\s*(?:(\d{1,2})\s*(?:โมง)?|โมง)\s*(ครึ่ง)?/, (x) => {
    const n = x[1] ? Number(x[1]) : 1;
    return n >= 1 && n <= 5 ? [12 + n, half(x[2])] : null;
  }],
  [/(?<!\d)(\d{1,2})\s*โมง\s*(ครึ่ง)?\s*(เช้า|เย็น)?\s*(ครึ่ง)?/, (x) => {
    const n = Number(x[1]); const mi = half(x[2] || x[4]);
    if (x[3] === 'เช้า') return n >= 5 && n <= 11 ? [n, mi] : null;
    if (x[3] === 'เย็น') return n >= 1 && n <= 6 ? [n + 12, mi] : null;
    if (n >= 7 && n <= 12) return [n, mi];
    return null; // bare "4 โมง" could be 04:00, 10:00 or 16:00
  }],
  [/(?<!\d)(\d)\s*ทุ่ม\s*(ครึ่ง)?/, (x) => (Number(x[1]) >= 1 && Number(x[1]) <= 5 ? [18 + Number(x[1]), half(x[2])] : null)],
  [/ตี\s*(\d)(?!\d)\s*(ครึ่ง)?/, (x) => (Number(x[1]) >= 1 && Number(x[1]) <= 5 ? [Number(x[1]), half(x[2])] : null)],
  [/(?<![\d:.])(\d{1,2})\s*(?:น\.|นาฬิกา)/, (x) => [Number(x[1]), 0]],
];

function localReminder(text, now = new Date()) {
  if (typeof text !== 'string') return null;
  let s = ` ${text.replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50)).replace(/\s+/g, ' ').trim()} `;
  if (s.length > 202) return null;
  const thai = /[฀-๿]/.test(s);
  let ambiguous = false;
  // Cut the first match out of s; a second match of the same rule = ambiguous.
  const take = (re) => {
    const x = re.exec(s);
    if (!x) return null;
    s = `${s.slice(0, x.index)} ${s.slice(x.index + x[0].length)}`;
    if (re.test(s)) ambiguous = true;
    return x;
  };
  const strip = (re) => { s = s.replace(re, ' '); };

  // To-do prefix, importance, reminder words.
  const todo = Boolean(take(/^\s*(?:to-?do|ต้องทำ)\s*:?/i));
  let importance = 0;
  if (take(/ห้ามพลาด|ห้ามลืม|\burgent\b|\bmust\s+not\s+miss\b|\bdon'?t\s+miss\b/i)) importance = 2;
  else if (take(/สำคัญ(?:มาก)?|\b(?:very\s+)?important\b/i)) importance = 1;
  strip(/(?:ช่วย)?เตือน(?:ฉัน|ผม|หนู|เรา|ด้วย|หน่อย)*(?:ว่า|ให้)?/g);
  strip(/อย่าลืม/g);
  strip(/\bremind\s+(?:me|us)\b(?:\s+(?:to|about|that|of)\b)?/gi);
  strip(/\bdon'?t\s+forget\b(?:\s+to\b)?/gi);
  strip(/\breminder\b:?|\bremind\b|\bplease\b/gi);

  let date = null; let time = null; let repeat = 'none';
  let monthDay = null; let weekDay = null; let dayOffset = null; let relative = null;

  // Relative: "อีก 30 นาที", "อีก 2 ชั่วโมง", "in 30 minutes".
  let x = take(/อีก\s*(\d{1,3})\s*(นาที|ชั่วโมง|ชม\.?)/) || take(/\bin\s+(\d{1,3})\s*(minutes?|mins?|hours?|hrs?|h)\b/i);
  if (x) {
    const n = Number(x[1]);
    const ms = /^(นาที|min)/i.test(x[2]) ? n * 60000 : n * 3600000;
    if (n < 1 || ms > 7 * DAY_MS) return null;
    relative = new Date(now.getTime() + ms);
  }

  // Repeats.
  if ((x = take(/ทุกวันที่\s*(\d{1,2})(?!\d)(?:\s*ของ(?:ทุก)?เดือน)?/))
    || (x = take(/\bevery\s+(?:month\s+on\s+the\s+)?(\d{1,2})(?:st|nd|rd|th)\b(?:\s+of\s+(?:the|every)\s+month\b)?/i))) {
    repeat = 'monthly'; monthDay = Number(x[1]);
    if (monthDay < 1 || monthDay > 31) return null;
  } else if ((x = take(/ทุก\s*วัน(จันทร์|อังคาร|พุธ|พฤหัสบดี|พฤหัส|ศุกร์|เสาร์|อาทิตย์)/))) {
    repeat = 'weekly'; weekDay = TH_DAYS[x[1]];
  } else if ((x = take(/\bevery\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i))) {
    repeat = 'weekly'; weekDay = EN_DAYS[x[1].toLowerCase()];
  } else if (take(/ทุกวัน(?:ธรรมดา|ทำงาน)|\bevery\s+(?:weekday|workday|work\s+day)\b|\bon\s+weekdays\b|\bweekdays\b/i)) {
    repeat = 'weekdays';
  } else if (take(/ทุกวัน|\bevery\s*day\b|\bdaily\b/i)) {
    repeat = 'daily';
  }

  // Day words.
  if (take(/มะรืน(?:นี้)?|\b(?:the\s+)?day\s+after\s+tomorrow\b/i)) dayOffset = 2;
  else if (take(/พรุ่งนี้|\btomorrow\b/i)) dayOffset = 1;
  else if (take(/วันนี้|คืนนี้|\btoday\b|\btonight\b/i)) dayOffset = 0;

  // Clock time.
  for (const [re, fn] of TIME_RULES) {
    const t = take(re);
    if (!t) continue;
    const hm = fn(t);
    if (!hm || hm[0] > 23 || hm[1] > 59 || time) return null; // unclear, or two times
    time = `${pad(hm[0])}:${pad(hm[1])}`;
  }
  if (ambiguous) return null;

  // Title: what is left, minus connective words at either end.
  let title = s.replace(/\s+/g, ' ').trim();
  const EN_EDGE = /^(?:(?:at|on|to|about|for|by|and|that|of)\b\s*)+|(?:\s*\b(?:at|on|to|about|for|by|and)\b)+$/i;
  const TH_EDGE = /^(?:ตอน|เวลา)+|(?:ด้วย|หน่อย|นะ|ครับ|ค่ะ|คะ|จ้า|ตอน|เวลา)+$/;
  for (let i = 0; i < 3; i += 1) title = title.replace(EN_EDGE, '').replace(TH_EDGE, '').replace(/^[\s:,\-–]+|[\s:,\-–]+$/g, '').trim();
  if (!title || (thai ? TH_LEFTOVER : EN_LEFTOVER).test(title) || EN_LEFTOVER.test(title)) return null;

  // Combine: one way of saying "when", no more.
  const kinds = [relative, repeat !== 'none' ? 1 : null, dayOffset !== null ? 1 : null].filter((v) => v !== null).length;
  if (kinds > 1 || (relative && time)) return null;
  if (relative) {
    date = ymdOf(relative); time = hmOf(relative);
  } else if (repeat !== 'none') {
    time = time || '09:00';
    const [h, mi] = time.split(':').map(Number);
    const p = bangkokParts(now);
    if (monthDay) {
      for (let k = 0; k < 13 && !date; k += 1) {
        const at = bkk(p.year, p.month + k, monthDay, h, mi);
        const lastDay = new Date(Date.UTC(p.year, p.month + k + 1, 0)).getUTCDate();
        if (monthDay <= lastDay && at > now) date = ymdOf(at);
      }
    } else if (weekDay !== null) {
      let diff = (weekDay - p.weekday + 7) % 7;
      if (diff === 0 && bkk(p.year, p.month, p.day, h, mi) <= now) diff = 7;
      date = ymdOf(bkk(p.year, p.month, p.day + diff, 12));
    }
  } else if (dayOffset !== null) {
    if (dayOffset === 0 && !time) return null; // "today" with no time: let the model decide
    const p = bangkokParts(now);
    date = ymdOf(bkk(p.year, p.month, p.day + dayOffset, 12));
    if (time && m.resolveRemindAt({ date, time }, now) <= now) return null; // already past
  } else if (!time && !todo) {
    return null; // no time, no date, not a to-do: maybe an expense ("นัดกินข้าว 300")
  }
  return { is_reminder: true, title: title.slice(0, 200), date, time, repeat, importance, category: null };
}

module.exports = { parseReminderText, looksLikeReminder, interpret, buildPrompt, localReminder };
