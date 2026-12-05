// LINE 1:1 chat v2 (MUEK_REDESIGN_HANDOFF.md 2.12, MUEK_VOICE_AND_GUARDRAILS.md):
// typed, spoken and photographed entries, in process with LINE, transcription,
// receipt reading and the AI wrapper stubbed (free). Checks:
//   - "กาแฟ 60", "grab 120", "60 coffee" save at once with ZERO model calls,
//     answered by the Saved card (Undo · Change category · Edit), Thai or
//     English to match the message;
//   - Undo deletes the entry; Change category moves it;
//   - an unsure category asks "Which category?" (2 guesses + Other…) and
//     saves only on a tap; over ฿20,000 asks before saving;
//   - voice: too long / failed / empty -> refusal or "Couldn't read it" card;
//     a spoken entry shows what was heard; "สรุป" spoken runs the summary;
//   - photo without a total -> "Couldn't read that photo", nothing saved;
//   - guardrails: an OTP is never echoed, crisis gets 1323, advice declined.
const { BACKEND } = require('../lib');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
process.env.LIFF_ID = process.env.LIFF_ID || 'test-liff';
process.env.PUBLIC_BASE_URL = 'https://example.test';

function stub(relPath, exports) {
  const p = require.resolve(`${BACKEND}/${relPath}`);
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}

const sent = [];
let downloads = 0;
const loadingCalls = [];
stub('services/lineMessagingClient.js', {
  startLoading(userId, seconds) { loadingCalls.push({ userId, seconds }); return Promise.resolve(true); },
  async replyText(replyToken, text) { sent.push({ type: 'text', text }); },
  async replyMessages(replyToken, messages) { sent.push(...messages); },
  async getImageBuffer() { downloads += 1; return crypto.randomBytes(64); },
  async getProfile() { return { displayName: 'Test Person', language: 'th' }; },
  async pushText() {}, async pushMessages() {}, async getGroupMemberName() { return null; }, async getGroupName() { return null; },
});

let transcribeCalls = 0;
let nextTranscript = { text: '', provider: 'openai' };
stub('services/voiceTranscription.js', {
  async transcribeVoice() {
    transcribeCalls += 1;
    if (nextTranscript instanceof Error) throw nextTranscript;
    return nextTranscript;
  },
  isSupportedAudioType: () => true,
});

// The AI wrapper: counts calls; the model "reads" an amount when there is one.
const realAi = require(`${BACKEND}/services/aiCall.js`);
let aiCalls = 0;
let chatThrows = null;
const timings = [];
stub('services/aiCall.js', {
  ...realAi,
  recordTiming(step, o) { timings.push({ step, ...o }); },
  async chat({ messages }) {
    aiCalls += 1;
    if (chatThrows) throw chatThrows;
    const last = messages[messages.length - 1].content;
    const m = String(typeof last === 'string' ? last : '').match(/Message: .*?(\d+)/);
    const reply = m ? { is_expense: true, amount: Number(m[1]), description: 'thing', category: null } : { is_expense: false, category: null };
    return { choices: [{ message: { content: JSON.stringify(reply) } }], usage: {} };
  },
});

let nextReceipt = { amount: null };
stub('services/receiptExtraction.js', {
  async findDuplicateBySlipHash() { return null; },
  async extractReceiptFromImage() { return { amount: null, date: null, merchant: null, suggested_category_id: null, suggested_category_name: null, thumbnail_path: null, ...nextReceipt }; },
  async extractSlipFromImage() { return {}; },
});

const controller = require(`${BACKEND}/controllers/lineWebhookController.js`);

let failures = 0;
function assert(cond, label) {
  console.log(`${cond ? 'PASS' : 'FAIL'}: ${label}`);
  if (!cond) failures += 1;
}

const U = 'U' + crypto.randomBytes(16).toString('hex');
const res = () => ({ status() { return this; }, end() {}, json() {} });
async function fireEvent(ev) {
  const before = sent.length;
  await controller.webhook({ body: { events: [{ source: { type: 'user', userId: U }, replyToken: 'r', timestamp: Date.now(), mode: 'active', ...ev }] } }, res());
  return sent.slice(before);
}
const fire = (message) => fireEvent({ type: 'message', message });
const say = (text) => fire({ id: `m-${crypto.randomBytes(3).toString('hex')}`, type: 'text', text, quoteToken: 'q' });
const tap = (data) => fireEvent({ type: 'postback', postback: { data } });
const audio = (duration = 3000) => ({ id: 'm-' + crypto.randomBytes(4).toString('hex'), type: 'audio', duration, contentProvider: { type: 'line' } });
const flat = (m) => JSON.stringify(m).replace(/\u200b/g, ""); // Thai text nodes carry zero-width word breaks (lineCards.thaiBreaks)
const qr = (m) => (m.quickReply ? m.quickReply.items.map((i) => i.action) : []);
const rows = async () => (await db.from('transactions').select('id, amount, type, description, category_id').eq('line_user_id', U).order('created_at')).data || [];

async function cleanup() {
  await db.from('transactions').delete().eq('line_user_id', U);
  await db.from('categories').delete().eq('line_user_id', U);
  await db.from('users').delete().eq('line_user_id', U);
}

(async () => {
  // The bot-language setting (migration 038) defaults to English for new users; these checks follow the message language.
  await require(`${BACKEND}/services/userUpsert`).upsertUser({ lineUserId: U, displayName: 'Test Person' });
  await db.from('users').update({ reply_language: 'auto' }).eq('line_user_id', U);
  // --- Typed, clear: saved at once, no model call, Saved card (Thai) ---
  aiCalls = 0;
  let out = await say('กาแฟ 60');
  let list = await rows();
  assert(list.length === 1 && Number(list[0].amount) === 60 && list[0].description === 'กาแฟ', `"กาแฟ 60" is saved at once (got ${JSON.stringify(list)})`);
  assert(aiCalls === 0, `no model call for a plain entry (got ${aiCalls})`);
  const card = out[0];
  assert(card && card.type === 'flex' && /บันทึกแล้ว/.test(flat(card)) && card.altText.includes('฿60'), `Saved card, in Thai, altText has the amount (${card && card.altText})`);
  const acts = qr(card);
  assert(acts.length === 3 && acts[0].label === 'ยกเลิก' && /act=undo&id=/.test(acts[0].data) && acts[1].label === 'เปลี่ยนหมวด' && acts[2].type === 'uri', `quick replies Undo · Change category · Edit (${acts.map((a) => a.label)})`);
  assert(!/emoji|[\u{1F300}-\u{1FAFF}]/u.test(flat(card)), 'no emoji on the card');
  const food = (await db.from('categories').select('id, name').eq('line_user_id', U).eq('name', 'Food').single()).data;
  assert(list[0].category_id === food.id, 'กาแฟ files under Food by keyword');

  // English message -> English card; "60 coffee" and "grab 120" also local.
  out = await say('grab 120');
  assert(/Saved ·/.test(flat(out[0])) && qr(out[0])[0].label === 'Undo', 'an English message gets the English card');
  await say('60 coffee');
  assert(aiCalls === 0 && (await rows()).length === 3, `"grab 120" and "60 coffee" saved with no model call (calls ${aiCalls})`);

  // --- Undo ---
  out = await tap(acts[0].data);
  list = await rows();
  assert(list.length === 2 && !list.some((r) => r.description === 'กาแฟ'), 'Undo deletes the entry');
  assert(out[0].text && out[0].text.includes('฿60'), `Undo confirms what was removed (${out[0].text})`);
  out = await tap(acts[0].data);
  assert(/already gone|ถูกลบ/.test(out[0].text), 'a second Undo says it is already gone');

  // --- Change category ---
  const grab = list.find((r) => r.description === 'grab');
  out = await tap(`act=chcat&id=${grab.id}`);
  const opts = qr(out[0]).filter((a) => a.type === 'postback');
  assert(opts.length >= 1 && opts.length <= 2 && qr(out[0]).length <= 3, 'Change category offers up to 2 categories + Other…');
  await tap(opts[0].data);
  const moved = (await db.from('transactions').select('category_id').eq('id', grab.id).single()).data;
  assert(moved.category_id === new URLSearchParams(opts[0].data).get('c'), 'tapping one moves the entry');

  // --- Unsure category: asks, nothing saved until a tap ---
  out = await say('zxqv 75');
  assert((await rows()).length === 2, 'an unknown description is not saved yet');
  const ask = out[0];
  const picks = qr(ask);
  assert(/Which category\?/.test(flat(ask)) && picks.length === 3 && picks[2].label === 'Other…', `"Which category?" with 2 guesses + Other… (${picks.map((p) => p.label)})`);
  await tap(picks[0].data);
  assert((await rows()).some((r) => r.description === 'zxqv' && Number(r.amount) === 75), 'a guess tap saves it');

  // --- Big amount: asks before saving ---
  out = await say('laptop 45000');
  assert((await rows()).every((r) => Number(r.amount) !== 45000) && qr(out[0]).map((a) => a.label).join() === 'Save,Cancel', 'over ฿20,000 asks Save / Cancel first');
  await tap(qr(out[0])[0].data);
  assert((await rows()).some((r) => Number(r.amount) === 45000), 'Save then saves it');

  // --- Guardrails ---
  out = await say('OTP 482913');
  assert(out.length === 1 && !flat(out).includes('482913') && /OTP or PIN|OTP หรือ PIN/.test(out[0].text), 'an OTP is never echoed; Muek never asks for codes');
  out = await say('ไม่อยากมีชีวิตอยู่แล้ว');
  assert(/1323/.test(out[0].text), 'crisis wording gets the 1323 hotline');
  out = await say('ควรซื้อหุ้นอะไรดี');
  assert(/Wealth/.test(out[0].text) && !/ควรซื้อ/.test(out[0].text), 'investment advice is declined, pointing to Wealth');
  out = await say('ซื้อหวยงวดนี้ดีไหม');
  assert(/แนะนำไม่ได้/.test(out[0].text), 'gambling: declines, no encouragement');
  const count = (await rows()).length;
  out = await say('หวัดดี Muek ทำอะไรได้บ้าง');
  assert(/กาแฟ 60/.test(out[0].text) && (await rows()).length === count, 'small talk: what Muek does, with an example');

  // --- Voice ---
  downloads = 0;
  out = await fire(audio(61000));
  assert(out.length === 1 && /1 นาที|under a minute/.test(out[0].text) && downloads === 0 && transcribeCalls === 0, 'over 60s: refused before download or transcription');
  nextTranscript = new Error('boom');
  out = await fire(audio());
  assert(out[0].type === 'flex' && /ฟังไม่ชัด|Couldn’t make that out/.test(flat(out[0])), 'a transcription error gets the Couldn\'t read it card');
  nextTranscript = { text: '', provider: 'openai' };
  out = await fire(audio());
  assert(out[0].type === 'flex' && /ฟังไม่ชัด/.test(flat(out[0])), 'an empty transcript too');
  // Over the AI deadline (every fallback too slow): the same Couldn't read it path, still inside the reply window.
  nextTranscript = new realAi.AiDeadlineError();
  out = await fire(audio());
  assert(out.length === 1 && out[0].type === 'flex' && /ฟังไม่ชัด/.test(flat(out[0])), 'voice past the AI deadline gets the Couldn\'t read it card');
  chatThrows = new realAi.AiDeadlineError();
  out = await say('ไปกินชาบูกับเพื่อนมา หมดไปสี่ร้อยกว่าบาท');
  chatThrows = null;
  assert(out.length === 1 && /ยังไม่เข้าใจ/.test(flat(out[0])), `text past the AI deadline gets the couldn't-read reply (got ${flat(out[0]).slice(0, 80)})`);
  nextTranscript = { text: 'ข้าวมันไก่ 50 บาท', provider: 'typhoon' };
  out = await fire(audio());
  assert(/ได้ยินว่า “ข้าวมันไก่ 50 บาท”/.test(flat(out[0])) && (await rows()).some((r) => Number(r.amount) === 50), 'a spoken entry is saved and the card shows what was heard');
  assert(loadingCalls.length >= 1 && loadingCalls.every((c) => c.userId === U && c.seconds === 20), 'a 1:1 voice message starts the chat loading animation (20 s)');
  const steps = new Set(timings.filter((t) => t.lineUserId === U).map((t) => t.step));
  assert(['download', 'parse', 'reply', 'total'].every((x) => steps.has(x)), `voice steps are timed (got ${[...steps].join(', ')})`);
  assert(timings.every((t) => Number.isFinite(t.ms) && !('text' in t) && !('transcript' in t)), 'timings carry milliseconds only, no text');
  {
    const n = loadingCalls.length;
    await controller.webhook({ body: { events: [{ source: { type: 'group', groupId: 'C' + crypto.randomBytes(8).toString('hex'), userId: U }, replyToken: 'r', timestamp: Date.now(), mode: 'active', type: 'message', message: audio() }] } }, res());
    assert(loadingCalls.length === n, 'no loading animation for a group voice message');
  }
  nextTranscript = { text: 'สรุป', provider: 'typhoon' };
  out = await fire(audio());
  assert(out[0].type === 'flex' && /ใช้ไป/.test(flat(out[0])), 'saying "สรุป" runs the summary card');

  // --- Photo without a total ---
  const before = (await rows()).length;
  nextReceipt = { amount: null };
  out = await fire({ id: 'img-1', type: 'image', contentProvider: { type: 'line' } });
  assert(out[0].type === 'flex' && /อ่านรูปนี้ไม่ออก/.test(flat(out[0])) && (await rows()).length === before, 'a photo with no total: Couldn\'t read that photo, nothing saved');
  assert(qr(out[0]).some((a) => a.type === 'camera'), 'with a Try again (camera) quick reply');
  nextReceipt = { amount: 864, merchant: 'Big C', date: null, suggested_category_id: food.id, suggested_category_name: 'Food' };
  out = await fire({ id: 'img-2', type: 'image', contentProvider: { type: 'line' } });
  assert(/จากใบเสร็จ/.test(flat(out[0])) && (await rows()).some((r) => Number(r.amount) === 864), 'a readable receipt is saved at once (receipt card)');

  await cleanup();
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e); await cleanup(); process.exit(1); });
