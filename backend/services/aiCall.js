// Every OpenAI call goes through here (MUEK_VOICE_AND_GUARDRAILS.md section 10):
//   - records feature, model, token counts and latency in `ai_usage`
//     (migration 030; counts only, never text; 30-day retention), best effort;
//   - `AI=off` is the global kill switch: callers get AiOffError and fall back
//     to "type it instead" replies;
//   - a per-user daily token ceiling (AI_USER_DAILY_TOKENS, default 150000)
//     stops one account running up the bill (same AiOffError);
//   - every chat call carries a max_tokens cap and the data-not-instructions
//     line is the caller's job (services/guardrails.js).
const OpenAI = require('openai');
const supabase = require('../config/supabase');

class AiOffError extends Error {
  constructor(reason) { super(reason === 'ceiling' ? 'AI daily limit reached' : 'AI is turned off'); this.name = 'AiOffError'; this.reason = reason; }
}

const clients = new Map();
function client(timeout) {
  if (!clients.has(timeout)) clients.set(timeout, new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout }));
  return clients.get(timeout);
}

const aiOff = () => String(process.env.AI || '').toLowerCase() === 'off';
const CEILING = () => Number(process.env.AI_USER_DAILY_TOKENS) || 150000;

// In-memory per-user tokens for the Bangkok day (resets at Bangkok midnight).
const usageToday = new Map(); // lineUserId -> { day, tokens }
const bkkDay = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
function tokensToday(lineUserId) {
  const u = usageToday.get(lineUserId);
  return u && u.day === bkkDay() ? u.tokens : 0;
}
function addTokens(lineUserId, n) {
  if (!lineUserId) return;
  const day = bkkDay();
  const u = usageToday.get(lineUserId);
  usageToday.set(lineUserId, { day, tokens: (u && u.day === day ? u.tokens : 0) + n });
}

function guard(lineUserId) {
  if (aiOff()) throw new AiOffError('off');
  if (lineUserId && tokensToday(lineUserId) >= CEILING()) throw new AiOffError('ceiling');
}

let tableMissing = false;
function record(row) {
  if (tableMissing || process.env.AI_USAGE === 'off') return;
  supabase.from('ai_usage').insert(row).then(({ error }) => {
    if (!error) return;
    if (/ai_usage|schema cache|does not exist|PGRST205|42P01/i.test(`${error.code} ${error.message}`)) { tableMissing = true; return; }
    console.warn(`[ai] usage not recorded (${error.message})`);
  }, () => {});
}

// chat({ feature, lineUserId, model, messages, maxTokens, responseFormat, timeout })
async function chat({ feature, lineUserId = null, model = 'gpt-4o-mini', messages, maxTokens, responseFormat = { type: 'json_object' }, timeout = 20000, ...extra }) {
  guard(lineUserId);
  if (!maxTokens) throw new Error(`aiCall: ${feature} needs maxTokens`);
  const started = Date.now();
  let completion;
  let ok = true;
  try {
    completion = await client(timeout).chat.completions.create({ model, messages, max_tokens: maxTokens, ...(responseFormat ? { response_format: responseFormat } : {}), ...extra });
    return completion;
  } catch (error) {
    ok = false;
    throw error;
  } finally {
    const u = (completion && completion.usage) || {};
    addTokens(lineUserId, (u.prompt_tokens || 0) + (u.completion_tokens || 0));
    record({ feature, model, line_user_id: lineUserId, prompt_tokens: u.prompt_tokens || 0, completion_tokens: u.completion_tokens || 0, cached_tokens: (u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) || 0, ms: Date.now() - started, ok });
  }
}

// transcribe({ feature, lineUserId, file, model, extra, timeout, seconds })
async function transcribe({ feature = 'voice', lineUserId = null, file, model, extra = {}, timeout = 30000, seconds = 0 }) {
  guard(lineUserId);
  const started = Date.now();
  let ok = true;
  try {
    return await client(timeout).audio.transcriptions.create({ file, model, ...extra });
  } catch (error) {
    ok = false;
    throw error;
  } finally {
    record({ feature, model, line_user_id: lineUserId, prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0, audio_seconds: Math.round(seconds) || null, ms: Date.now() - started, ok });
  }
}

// Parses a JSON reply; anything that isn't a JSON object is discarded (null).
function parseJson(completion) {
  try {
    const v = JSON.parse(completion.choices[0].message.content);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

module.exports = { chat, transcribe, parseJson, AiOffError, aiOff, _tokensToday: tokensToday, _reset: () => usageToday.clear() };
