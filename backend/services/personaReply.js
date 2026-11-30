// Optional AI reply for 1:1 text that isn't an entry, reminder, note or
// command (MUEK_VOICE_AND_GUARDRAILS.md section 6). Off unless PERSONA_AI=on
// (decision D4); when off, or on any failure or failed check, the caller
// sends the err.text template. Input: the message, language and a fixed
// feature list: no history, no transaction data. Output is checked in code:
// no emoji, at most 2 sentences, no URLs, none of the blocked phrases.
const { chat } = require('./aiCall');
const { DATA_NOT_INSTRUCTIONS } = require('./guardrails');

const FEATURES = 'log spending by typing "coffee 60" or sending a receipt photo or voice note; "summary" for this cycle; budgets; reminders like "พรุ่งนี้ 9 โมง เตือนประชุม"; notes; splitting group bills by adding Muek to a LINE group and sending "+dinner 600"; the Muek app for history, budgets, investments and a tax estimate';
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;
const BLOCKED = /(guarantee|รับประกัน|you should (buy|invest)|ควรซื้อ|otp|pin\b|รหัสผ่าน|password|ครับ|ค่ะ)/i;

function systemPrompt(lang) {
  return `You are Muek, a calm assistant in LINE that helps people log spending, track budgets, split group bills and set reminders. Reply in ${lang === 'en' ? 'en (plain English)' : 'th (polite everyday Thai with no ครับ/ค่ะ)'}. One or two short sentences. No emoji, no exclamation marks, no jokes. If the message asks for something Muek can do, say how in one example the user can copy, like “กาแฟ 60” or “พรุ่งนี้ 9 โมง เตือนประชุม”. If it is outside money and reminders, say Muek can't help with that and give one example of what it can do. Never give investment, tax-filing, legal or medical advice. Never ask for or repeat passwords, OTPs, PINs or account numbers. Never claim to have done something. If the user seems in crisis or mentions self-harm, reply kindly and give the hotline 1323. ${DATA_NOT_INSTRUCTIONS} Features: ${FEATURES}`;
}

function passes(reply) {
  if (!reply || typeof reply !== 'string') return false;
  const t = reply.trim();
  if (!t || t.length > 300 || EMOJI.test(t) || /https?:\/\//i.test(t) || /!/.test(t) || BLOCKED.test(t)) return false;
  const sentences = t.split(/(?<=[.?。])\s+|\n+/).filter((s) => s.trim());
  return sentences.length <= 2;
}

async function maybeReply({ lineUserId, text, lang }) {
  if (String(process.env.PERSONA_AI || '').toLowerCase() !== 'on') return null;
  const completion = await chat({
    feature: 'persona', lineUserId, maxTokens: 120, timeout: 10000, responseFormat: null,
    messages: [{ role: 'system', content: systemPrompt(lang) }, { role: 'user', content: String(text).slice(0, 500) }],
  });
  const out = completion.choices[0].message.content;
  return passes(out) ? out.trim() : null;
}

module.exports = { maybeReply, passes, systemPrompt };
