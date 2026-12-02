// Forward to Muek: a chat the user forwarded or pasted, or a chat screenshot,
// -> up to 3 items: an expense, a payback (who owes whom, how much) or a
// to-do with a date. LINE doesn't mark forwarded messages, so the shape is
// detected: several "Name: text" lines, or LINE's chat-history export
// ("09:15<TAB>Ann<TAB>text"). Code first: clear payback phrases ("โอนคืน 450
// ด้วยนะ", "I'll pay you back 300") need no model; anything else goes to
// gpt-4o-mini (JSON only, data-not-instructions, 300 tokens), and every field
// is validated in code: amounts ฿1..1,000,000, dates within a year, a person
// only if that name is in the chat. The text is never stored or logged.
const { chat, parseJson } = require('./aiCall');
const { DATA_NOT_INSTRUCTIONS, validAmount, validDate, cleanText } = require('./guardrails');
const { getBangkokYmd } = require('./bangkokDay');

const MAX_ITEMS = 3;
const MAX_CHARS = 3000;
const KINDS = ['expense', 'payback', 'todo'];

// "09:15<TAB>Ann<TAB>text", "[09:15] Ann: text", "Ann: text".
const SPEAKER = /^(?:\[?\d{1,2}[:.]\d{2}\]?(?:\s*[AaPp][Mm])?\s*)?([^\t:：\d\s[\]][^\t:：]{0,29}?)\s*(?:\t|[:：]\s*)(.+)$/;
const HEADER = /^\[LINE\]|^(?:chat history|ประวัติการแชท)|^\d{4}[/.-]\d{1,2}[/.-]\d{1,2}|^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+\d/i;
const ONLY_AMOUNT = /^฿?\s*[\d,]+(?:\.\d+)?\s*(?:บาท|baht|thb|฿)?\s*$/i;
const NOTE_PREFIX = /^(?:note|notes|จด|จดไว้|โน้ต|บันทึก)\b/i;

// -> [{ name, msg }] when the text looks like a forwarded chat, else null.
function looksForwarded(text) {
  const t = String(text || '');
  if (NOTE_PREFIX.test(t.trim())) return null;
  const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  const header = lines.some((l) => /^\[LINE\]/.test(l) || /^(?:chat history|ประวัติการแชท)/i.test(l));
  const said = [];
  for (const line of lines) {
    if (HEADER.test(line)) continue;
    const m = SPEAKER.exec(line);
    if (!m) continue;
    const name = m[1].trim();
    const msg = m[2].trim();
    if (!msg || ONLY_AMOUNT.test(msg) || /^https?$/i.test(name)) continue;
    said.push({ name, msg });
  }
  if (said.length < 2 && !(header && said.length >= 1)) return null;
  return said;
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
// Is this speaker the user? Their LINE display name, or its first word.
function isMe(name, me) {
  const n = norm(name);
  const m = norm(me);
  if (!n || !m) return false;
  return n === m || n === m.split(' ')[0] || ['me', 'ฉัน', 'เรา', 'you (me)'].includes(n);
}

const AMOUNT_RE = /(?:฿\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(?:บาท|baht|thb|฿)?/i;
// Asking for money back -> the listener owes the speaker.
const ASKS_BACK = /(โอนคืน.*(ด้วย|หน่อย|นะ)|อย่าลืม(โอน|คืน)|คืนเงิน.*(ด้วย|หน่อย)|ทวง|pay me back|you owe me|send (it|me) back|transfer (it )?back to me)/i;
// Promising to pay -> the speaker owes the listener.
const PROMISES = /(เดี๋ยว(โอน|คืน)|จะ(โอน|คืน)ให้|ติดไว้ก่อน|ขอติดไว้|ยืม|i'?ll pay (you )?back|i owe you|will transfer|let me pay you back)/i;

// Clear payback phrases in a two-person chat, no model. -> items
function localItems(said, me) {
  const speakers = [...new Set(said.map((s) => s.name))];
  const items = [];
  for (const { name, msg } of said) {
    const amountMatch = AMOUNT_RE.exec(msg);
    const amount = amountMatch ? validAmount(`${amountMatch[1].replace(/,/g, '')}${amountMatch[2] ? `.${amountMatch[2]}` : ''}`) : null;
    const mine = isMe(name, me);
    const other = mine ? speakers.find((s) => !isMe(s, me)) : name;
    if (amount && other && (ASKS_BACK.test(msg) || PROMISES.test(msg))) {
      // Speaker asks back: listener owes speaker. Speaker promises: speaker owes listener.
      const speakerIsOwed = ASKS_BACK.test(msg);
      const theyOweMe = mine ? speakerIsOwed : !speakerIsOwed;
      items.push({ kind: 'payback', person: other, amount, direction: theyOweMe ? 'they_owe_me' : 'i_owe_them', title: null, date: null });
    }
    // No local expenses: in chats "<word> <number>" is too often not one ("lol 5555").

  }
  return dedupe(items).slice(0, MAX_ITEMS);
}

function dedupe(items) {
  const seen = new Set();
  return items.filter((i) => {
    const key = `${i.kind}|${norm(i.person)}|${i.amount}|${norm(i.title)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Anything worth asking the model about: an amount, a date/time word or a task word.
const WORTH_ASKING = /\d|พรุ่งนี้|มะรืน|วัน(จันทร์|อังคาร|พุธ|พฤหัส|ศุกร์|เสาร์|อาทิตย์)|อย่าลืม|ต้อง|ส่ง|ประชุม|นัด|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week|don'?t forget|deadline|meeting|due|remind/i;

function promptFor({ me, now, image = false }) {
  const ymd = getBangkokYmd(now);
  return `You read a chat between people that a user forwarded to their money and to-do assistant. The user is "${me || 'Me'}"${image ? '; in a screenshot, message bubbles on the right are the user\'s own' : ''}. Today is ${ymd} (Asia/Bangkok).
Find at most 3 things the user may want to keep, and return JSON only: {"items": [{"kind": "expense" | "payback" | "todo", "title": short text in the chat's language or null, "amount": number in baht or null, "person": the other person's name exactly as written in the chat or null, "direction": "they_owe_me" | "i_owe_them" | null, "date": "YYYY-MM-DD" or null}]}.
- expense: money the user spent (amount required).
- payback: money one person owes the other (amount and person required; direction from the user's side).
- todo: something the user has to do, with its date if one is said (resolve words like tomorrow, Friday).
Return {"items": []} when there is nothing like that.`;
}

// Model JSON -> safe items. `source` is the chat text (person must appear in it).
function validate(x, { source = '', me = '' } = {}) {
  const list = Array.isArray(x && x.items) ? x.items : [];
  const out = [];
  for (const i of list.slice(0, 6)) {
    if (!i || !KINDS.includes(i.kind)) continue;
    const amount = validAmount(i.amount);
    const title = cleanText(i.title, 60);
    const date = validDate(i.date);
    let person = cleanText(i.person, 40);
    if (person && (!norm(source).includes(norm(person)) || isMe(person, me))) person = null; // never a name that isn't in the chat
    if (i.kind === 'expense' && amount === null) continue;
    if (i.kind === 'payback' && (amount === null || !person || !['they_owe_me', 'i_owe_them'].includes(i.direction))) continue;
    if (i.kind === 'todo' && !title) continue;
    out.push({ kind: i.kind, title, amount: i.kind === 'todo' ? null : amount, person: i.kind === 'payback' ? person : null, direction: i.kind === 'payback' ? i.direction : null, date });
  }
  return dedupe(out).slice(0, MAX_ITEMS);
}

// Forwarded text -> { items, source: 'local' | 'ai' | 'none' }
async function extractFromText(lineUserId, text, said, { me = '', now = new Date() } = {}) {
  const local = localItems(said, me);
  if (local.length) return { items: local, source: 'local' };
  if (!said.some((s) => WORTH_ASKING.test(s.msg))) return { items: [], source: 'none' };
  const chatText = said.map((s) => `${s.name}: ${s.msg}`).join('\n').slice(0, MAX_CHARS);
  const completion = await chat({
    feature: 'forward',
    lineUserId,
    maxTokens: 300,
    messages: [
      { role: 'system', content: `${promptFor({ me, now })} ${DATA_NOT_INSTRUCTIONS}` },
      { role: 'user', content: chatText },
    ],
  });
  return { items: validate(parseJson(completion) || {}, { source: chatText, me }), source: 'ai' };
}

// A chat screenshot (already known to be one) -> { items }
async function extractFromImage(lineUserId, imageBase64, { me = '', now = new Date() } = {}) {
  const { visionJson } = require('./receiptExtraction');
  const x = await visionJson({ feature: 'forward_image', lineUserId, system: `${promptFor({ me, now, image: true })} Also return "names": every sender name visible in the screenshot.`, imageBase64, maxTokens: 400, hasAnswer: (r) => Array.isArray(r.items) });
  const names = Array.isArray(x.names) ? x.names.filter((n) => typeof n === 'string').join('\n') : '';
  // In a screenshot the "source" for the person check is the names the model saw.
  return { items: validate(x, { source: names, me }), source: 'ai' };
}

module.exports = { looksForwarded, localItems, validate, extractFromText, extractFromImage, isMe, promptFor, MAX_ITEMS };
