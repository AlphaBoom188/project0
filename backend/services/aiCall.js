// Every AI call goes through here (providers: services/aiProviders.js, routes: services/aiRoutes.js) (MUEK_VOICE_AND_GUARDRAILS.md section 10):
//   - records feature, model, token counts and latency in `ai_usage`
//     (migration 030; counts only, never text; 30-day retention), best effort;
//   - `AI=off` is the global kill switch: callers get AiOffError and fall back
//     to "type it instead" replies;
//   - a per-user daily token ceiling (AI_USER_DAILY_TOKENS, default 150000)
//     stops one account running up the bill (same AiOffError);
//   - every chat call carries a max_tokens cap and the data-not-instructions
//     line is the caller's job (services/guardrails.js).
const supabase = require('../config/supabase');
const { PROVIDERS, usable } = require('./aiProviders');
const { taskFor, routeFor } = require('./aiRoutes');

// The whole call (every fallback) ran past its deadline: callers treat it like
// an unreadable message ("Couldn't read it"), so a bot reply still lands
// inside LINE's reply window.
class AiDeadlineError extends Error {
  constructor() { super('AI took too long'); this.name = 'AiDeadlineError'; }
}
const DEADLINE_MS = () => Number(process.env.AI_DEADLINE_MS) || 25000;
const MIN_ATTEMPT_MS = 1500; // not worth starting an attempt with less left

class AiOffError extends Error {
  constructor(reason) { super(reason === 'ceiling' ? 'AI daily limit reached' : reason === 'no_provider' ? 'No AI provider is available' : 'AI is turned off'); this.name = 'AiOffError'; this.reason = reason; }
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
let providerColumn = true; // migration 037; before it, the provider rides on the model ("typhoon:...")
function record(row) {
  if (tableMissing || process.env.AI_USAGE === 'off') return;
  const send = (r) => supabase.from('ai_usage').insert(r).then(({ error }) => {
    if (!error) return;
    if (providerColumn && /provider/i.test(error.message || '')) {
      providerColumn = false;
      send(withoutProvider(row));
      return;
    }
    if (/ai_usage|schema cache|does not exist|PGRST205|42P01/i.test(`${error.code} ${error.message}`)) { tableMissing = true; return; }
    console.warn(`[ai] usage not recorded (${error.message})`);
  }, () => {});
  send(providerColumn ? row : withoutProvider(row));
}
function withoutProvider({ provider, ...rest }) {
  return { ...rest, model: provider && provider !== 'openai' ? `${provider}:${rest.model}` : rest.model };
}

// One step of a voice message's journey (download, convert, stt, parse, reply,
// total) as a count: feature 'voice_step:<step>' with ms set, never any text or
// audio. Best effort; AI_USAGE=off stops it like every usage row.
function recordTiming(step, { lineUserId = null, ms, ok = true, provider = null, model = null } = {}) {
  if (!Number.isFinite(ms)) return;
  record({ feature: `voice_step:${step}`, provider: provider || 'local', model: model || step, line_user_id: lineUserId, prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0, ms: Math.round(ms), ok });
}

// A 404 or 400 about the model itself (retired, not found, a parameter it
// doesn't take): the next model may well work, so it's worth a fallback, but
// only while there is a next entry.
function modelProblem(error) {
  const status = error && (error.status || (error.response && error.response.status));
  if (status !== 404 && status !== 400) return false;
  const code = String((error && (error.code || (error.error && error.error.code))) || '');
  if (/model_not_found|unsupported_parameter|unsupported_value|model_not_supported/i.test(code)) return true;
  return /\bmodel\b|deprecated|does not exist|not supported|unsupported (parameter|value)/i.test(String(error && error.message));
}

// Worth trying the next model: timeouts, network errors, 429 and 5xx.
// Any other 4xx (bad request, auth) is our bug or config and goes straight up.
function retryable(error) {
  const status = error && (error.status || (error.response && error.response.status));
  if (status === 429 || (status >= 500 && status < 600)) return true;
  if (status) return false;
  return /timeout|timed out|ECONN|ENOTFOUND|EAI_AGAIN|socket|network|fetch failed/i.test(`${error && error.name} ${error && error.message}`);
}
const hasImage = (messages) => messages.some((m) => Array.isArray(m.content) && m.content.some((c) => c && c.type === 'image_url'));
const JSON_ONLY = 'Answer with one JSON object only, no other text.';

// chat({ feature, lineUserId, messages, maxTokens, responseFormat, timeout, route? })
// The task's route (services/aiRoutes.js) is tried in order; each attempt is
// one ai_usage row with its provider and model. `route` ([{ provider, model }])
// is for the eval script; `model` alone pins an OpenAI model.
async function chat({ feature, lineUserId = null, model = null, route = null, messages, maxTokens, responseFormat = { type: 'json_object' }, timeout = 20000, deadline = null, ...extra }) {
  guard(lineUserId);
  const until = deadline || Date.now() + DEADLINE_MS(); // one budget across every fallback
  if (!maxTokens) throw new Error(`aiCall: ${feature} needs maxTokens`);
  const need = hasImage(messages) ? 'vision' : 'chat';
  const wantJson = Boolean(responseFormat && responseFormat.type === 'json_object');
  const list = route || (model ? [{ provider: 'openai', model }] : routeFor(taskFor(feature)));
  let lastError = null;
  const usableList = list.filter((e) => usable(e.provider, need));
  for (const [idx, { provider, model: m }] of usableList.entries()) {
    const left = until - Date.now();
    if (left < MIN_ATTEMPT_MS) throw new AiDeadlineError();
    const p = PROVIDERS[provider];
    const started = Date.now();
    let completion = null;
    let ok = true;
    try {
      const msgs = wantJson && !p.jsonMode ? [...messages, { role: 'system', content: JSON_ONLY }] : messages;
      const params = { model: m, messages: msgs, max_tokens: maxTokens, ...(responseFormat && p.jsonMode ? { response_format: responseFormat } : {}), ...extra };
      completion = await p.client(timeout).chat.completions.create(p.params ? p.params(m, params) : params, { timeout: Math.min(timeout, left) });
      if (wantJson && parseJson(completion) === null) {
        ok = false;
        lastError = new Error(`${provider}:${m} did not answer with JSON`);
        continue;
      }
      completion.provider = provider;
      completion.routed_model = m;
      return completion;
    } catch (error) {
      ok = false;
      lastError = error;
      const isLast = idx === usableList.length - 1;
      if (!retryable(error) && !(modelProblem(error) && !isLast)) throw error;
      if (Date.now() >= until) throw new AiDeadlineError();
      console.warn(`[ai] ${feature} on ${provider}:${m} failed (${error.status || error.name}); trying the next model`);
    } finally {
      const u = (completion && completion.usage) || {};
      addTokens(lineUserId, (u.prompt_tokens || 0) + (u.completion_tokens || 0));
      record({ feature, provider, model: m, line_user_id: lineUserId, prompt_tokens: u.prompt_tokens || 0, completion_tokens: u.completion_tokens || 0, cached_tokens: (u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) || 0, ms: Date.now() - started, ok });
    }
  }
  if (lastError) throw lastError;
  throw new AiOffError('no_provider');
}

// transcribe({ feature, lineUserId, input, seconds, extra })
// `input(provider)` returns the file to send to that provider ({ file } from
// openai.toFile) or null when it can't take this audio (then it's skipped).
// An empty transcript moves on like a failure. -> { text, provider, model }.
async function transcribe({ feature = 'voice', lineUserId = null, input, seconds = 0, extra = {}, timeout = 20000, route = null, deadline = null }) {
  guard(lineUserId);
  const until = deadline || Date.now() + DEADLINE_MS();
  let lastError = null;
  for (const { provider, model } of route || routeFor(taskFor(feature))) {
    if (!usable(provider, 'transcribe')) continue;
    const prepared = await input(provider);
    if (!prepared) continue;
    const left = until - Date.now();
    if (left < MIN_ATTEMPT_MS) throw new AiDeadlineError();
    const started = Date.now();
    let ok = true;
    try {
      const result = await PROVIDERS[provider].client(timeout).audio.transcriptions.create({ file: prepared.file, model, ...(extra[provider] || {}) }, { timeout: Math.min(timeout, left) });
      const text = String((result && result.text) || '').trim();
      if (text) return { text, provider, model };
      ok = false;
      lastError = new Error(`${provider}:${model} returned an empty transcript`);
    } catch (error) {
      ok = false;
      lastError = error;
      console.warn(`[voice] ${provider}:${model} failed (${error.status || ''} ${error.message}); trying the next model`);
    } finally {
      record({ feature, provider, model, line_user_id: lineUserId, prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0, audio_seconds: Math.round(seconds) || null, ms: Date.now() - started, ok });
    }
  }
  if (lastError) throw lastError;
  throw new AiOffError('no_provider');
}

// Parses a JSON reply; anything that isn't a JSON object is discarded (null).
function parseJson(completion) {
  try {
    const raw = String(completion.choices[0].message.content || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

module.exports = { chat, transcribe, recordTiming, parseJson, AiOffError, AiDeadlineError, DEADLINE_MS, aiOff, retryable, modelProblem, _tokensToday: tokensToday, _reset: () => usageToday.clear() };
