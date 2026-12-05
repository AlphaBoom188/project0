// Model routing (services/aiRoutes.js, aiProviders.js, aiCall.js): route
// table and env overrides, per-provider kill switch, fallback on timeout /
// 5xx / invalid JSON, no fallback on a 4xx, vision skips text-only providers,
// voice falls through an empty transcript. Providers are stubbed (free).
process.env.AI_USAGE = 'off';
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test';
process.env.TYPHOON_API_KEY = process.env.TYPHOON_API_KEY || 'test';
const { BACKEND } = require('../lib');
const routes = require(`${BACKEND}/services/aiRoutes.js`);
const { PROVIDERS } = require(`${BACKEND}/services/aiProviders.js`);
const ai = require(`${BACKEND}/services/aiCall.js`);

let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };

// Fake clients: behaviour per "provider:model" -> 'ok' | 'bad-json' | status number | 'timeout' | 'empty'.
const plan = {};
const calls = [];
const reply = (content) => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
const fail = (status) => Object.assign(new Error(`HTTP ${status}`), { status });
function fakeClient(provider) {
  return () => ({
    chat: { completions: { create: async ({ model, response_format: rf, messages }, opts = {}) => {
      calls.push({ provider, model, timeout: opts.timeout, json: Boolean(rf), jsonHint: messages.some((m) => m.role === 'system' && /one JSON object/.test(m.content)) });
      const how = plan[`${provider}:${model}`] || 'ok';
      if (how === 'gone') throw Object.assign(new Error(`The model \`${model}\` does not exist`), { status: 404, code: 'model_not_found' });
      if (how === 'badparam') throw Object.assign(new Error("Unsupported parameter: 'max_tokens'"), { status: 400, code: 'unsupported_parameter' });
      if (how === 'slow') { await new Promise((r) => setTimeout(r, opts.timeout || 1000)); throw Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' }); }
      if (how === 'timeout') throw Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' });
      if (typeof how === 'number') throw fail(how);
      if (how === 'bad-json') return reply('Sure! Here is the answer.');
      if (how === 'fenced') return reply('```json\n{"amount": 60}\n```');
      return reply('{"amount": 60}');
    } } },
    audio: { transcriptions: { create: async ({ model }, opts = {}) => {
      calls.push({ provider, model, timeout: opts.timeout });
      const how = plan[`${provider}:${model}`] || 'ok';
      if (how === 'slowasr') { await new Promise((r) => setTimeout(r, opts.timeout || 1000)); throw Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' }); }
      if (typeof how === 'number') throw fail(how);
      return { text: how === 'empty' ? '  ' : 'กาแฟ 60' };
    } } },
  });
}
PROVIDERS.openai.client = fakeClient('openai');
PROVIDERS.typhoon.client = fakeClient('typhoon');
const reset = () => { calls.length = 0; for (const k of Object.keys(plan)) delete plan[k]; };
const msgs = [{ role: 'user', content: 'กาแฟ 60' }];

(async () => {
  // --- Route table ---
  assert(['vision', 'text_parse', 'categorize', 'statement_categories', 'forward', 'voice', 'reminder_parse'].every((t) => routes.TASKS.includes(t)), 'every task the owner listed has a route');
  assert(routes.taskFor('receipt:low') === 'vision' && routes.taskFor('tax_50tawi') === 'vision' && routes.taskFor('forward_image') === 'vision' && routes.taskFor('text_parse') === 'text_parse', 'features map to tasks');
  assert(JSON.stringify(routes.routeFor('voice', {})) === JSON.stringify([{ provider: 'typhoon', model: 'typhoon-asr-realtime' }, { provider: 'openai', model: 'gpt-4o-mini-transcribe' }]), 'voice: Typhoon first, then OpenAI');
  const D = routes.DEFAULT_ROUTES;
  assert(D.text_parse[0] === 'openai:gpt-5-nano' && D.statement_categories[0] === 'openai:gpt-5-nano' && D.forward[0] === 'openai:gpt-5-nano' && D.vision[0] === 'openai:gpt-4.1-mini', 'approved switches: text parse, statements, forwards on gpt-5-nano; vision on gpt-4.1-mini');
  assert([D.text_parse, D.statement_categories, D.forward, D.vision].every((l) => l[l.length - 1] === 'openai:gpt-4o-mini'), 'gpt-4o-mini stays as their fallback');
  assert(D.categorize.join() === 'openai:gpt-4o-mini' && D.reminder_parse.join() === 'openai:gpt-4o-mini', 'categorize and reminder parse stay on gpt-4o-mini');
  assert(Object.values(D).flat().every((e) => !e.startsWith('typhoon:') || e === 'typhoon:typhoon-asr-realtime'), 'Typhoon chat is on no default route (user text stays off it)');
  // GPT-5 family gets max_completion_tokens and the lowest reasoning effort.
  const pp = PROVIDERS.openai.params('gpt-5-nano', { model: 'gpt-5-nano', max_tokens: 150, messages: [] });
  assert(pp.max_completion_tokens === 600 && pp.reasoning_effort === 'minimal' && !('max_tokens' in pp), 'gpt-5-nano: max_completion_tokens and minimal effort');
  assert(PROVIDERS.openai.params('gpt-4o-mini', { max_tokens: 150 }).max_tokens === 150, 'other models keep max_tokens');
  const o = routes.routeFor('categorize', { AI_ROUTE_CATEGORIZE: 'openai:gpt-4.1-nano, openai:gpt-4o-mini' });
  assert(o.length === 2 && o[0].model === 'gpt-4.1-nano' && o[1].model === 'gpt-4o-mini', 'AI_ROUTE_<TASK> overrides with a fallback');
  assert(routes.routeFor('categorize', { AI_ROUTE_CATEGORIZE: 'nonsense' })[0].model === 'gpt-4o-mini', 'a broken override falls back to the default');

  // --- Fallback ---
  reset();
  let c = await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'a' }, { provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 });
  assert(c.routed_model === 'a' && calls.length === 1, 'the first model answers: no fallback');
  reset(); plan['openai:a'] = 503;
  c = await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'a' }, { provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 });
  assert(c.routed_model === 'b' && calls.length === 2, 'a 5xx moves to the next model');
  reset(); plan['openai:a'] = 'timeout';
  c = await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'a' }, { provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 });
  assert(c.routed_model === 'b', 'a timeout moves to the next model');
  reset(); plan['openai:a'] = 'bad-json';
  c = await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'a' }, { provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 });
  assert(c.routed_model === 'b' && ai.parseJson(c).amount === 60, 'invalid JSON moves to the next model');
  reset(); plan['openai:a'] = 429;
  c = await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'a' }, { provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 });
  assert(c.routed_model === 'b', 'a 429 moves to the next model');
  reset(); plan['openai:a'] = 400;
  let err = null;
  try { await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'a' }, { provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 }); } catch (e) { err = e; }
  assert(err && err.status === 400 && calls.length === 1, 'a 400 is our bug: thrown, not retried');
  reset(); plan['openai:a'] = 500; plan['openai:b'] = 502;
  err = null;
  try { await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'a' }, { provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 }); } catch (e) { err = e; }
  assert(err && err.status === 502, 'when every model fails, the last error is thrown');

  // --- A model that's gone or won't take a parameter: fall back, unless it's the last entry ---
  const modelGone = Object.assign(new Error('The model `gpt-5-nano` has been deprecated'), { status: 404, code: 'model_not_found' });
  const badParam = Object.assign(new Error("Unsupported parameter: 'max_tokens' is not supported with this model."), { status: 400, code: 'unsupported_parameter' });
  assert(ai.modelProblem(modelGone) && ai.modelProblem(badParam) && !ai.modelProblem(fail(400)) && !ai.modelProblem(fail(401)), 'modelProblem: 404 model / 400 unsupported parameter, not a plain 400 or 401');
  reset(); plan['openai:a'] = 'gone';
  c = await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'a' }, { provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 });
  assert(c.routed_model === 'b' && calls.length === 2, 'a retired model (404) falls back to the next one');
  reset(); plan['openai:a'] = 'badparam';
  c = await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'a' }, { provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 });
  assert(c.routed_model === 'b', 'an unsupported parameter (400) falls back to the next one');
  reset(); plan['openai:b'] = 'gone';
  err = null;
  try { await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 }); } catch (e) { err = e; }
  assert(err && err.status === 404 && calls.length === 1, 'on the last entry the 404 is thrown');

  // --- One deadline across every fallback ---
  reset(); plan['openai:a'] = 'slow'; plan['openai:b'] = 'slow';
  let t0 = Date.now();
  err = null;
  try { await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'a' }, { provider: 'openai', model: 'b' }, { provider: 'openai', model: 'c' }], messages: msgs, maxTokens: 50, deadline: Date.now() + 2500 }); } catch (e) { err = e; }
  const took = Date.now() - t0;
  assert(err instanceof ai.AiDeadlineError && took < 3500, `slow models stop at the overall deadline (took ${took} ms, got ${err && err.name})`);
  assert(calls[0].timeout <= 2500 && (calls[1] ? calls[1].timeout < calls[0].timeout : true), `each attempt gets only what is left (timeouts ${calls.map((x) => x.timeout).join(', ')})`);
  reset();
  err = null;
  try { await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'a' }], messages: msgs, maxTokens: 50, deadline: Date.now() + 500 }); } catch (e) { err = e; }
  assert(err instanceof ai.AiDeadlineError && calls.length === 0, 'too little time left: no attempt starts, AiDeadlineError');
  reset(); plan['typhoon:typhoon-asr-realtime'] = 'slowasr'; plan['openai:gpt-4o-mini-transcribe'] = 'slowasr';
  t0 = Date.now(); err = null;
  try { await ai.transcribe({ feature: 'voice', input: async () => ({ file: 'x' }), deadline: Date.now() + 2500 }); } catch (e) { err = e; }
  assert(err instanceof ai.AiDeadlineError || Date.now() - t0 < 3500, `voice keeps the same deadline (took ${Date.now() - t0} ms)`);
  assert(ai.DEADLINE_MS() === 25000, 'default budget: 25 s (AI_DEADLINE_MS)');

  // --- Providers ---
  reset(); plan['typhoon:t'] = 'fenced';
  c = await ai.chat({ feature: 'text_parse', route: [{ provider: 'typhoon', model: 't' }], messages: msgs, maxTokens: 50 });
  assert(c.provider === 'typhoon' && ai.parseJson(c).amount === 60 && calls[0].json === false && calls[0].jsonHint, 'Typhoon: JSON asked in the prompt, code fences stripped');
  reset();
  c = await ai.chat({ feature: 'receipt:low', route: [{ provider: 'typhoon', model: 't' }, { provider: 'openai', model: 'v' }], messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } }] }], maxTokens: 50 });
  assert(c.provider === 'openai' && calls.length === 1, 'an image skips a text-only provider');
  reset(); process.env.AI_PROVIDER_TYPHOON = 'off';
  c = await ai.chat({ feature: 'text_parse', route: [{ provider: 'typhoon', model: 't' }, { provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 });
  assert(c.provider === 'openai' && calls.every((x) => x.provider === 'openai'), 'AI_PROVIDER_TYPHOON=off skips Typhoon');
  delete process.env.AI_PROVIDER_TYPHOON;
  reset(); process.env.AI_PROVIDER_OPENAI = 'off';
  err = null;
  try { await ai.chat({ feature: 'text_parse', route: [{ provider: 'openai', model: 'b' }], messages: msgs, maxTokens: 50 }); } catch (e) { err = e; }
  assert(err instanceof ai.AiOffError && err.reason === 'no_provider', 'no usable provider -> AiOffError (callers already handle it)');
  delete process.env.AI_PROVIDER_OPENAI;
  process.env.AI = 'off';
  err = null;
  try { await ai.chat({ feature: 'text_parse', messages: msgs, maxTokens: 50 }); } catch (e) { err = e; }
  assert(err instanceof ai.AiOffError && calls.length === 0, 'AI=off still turns everything off');
  delete process.env.AI;

  // --- Voice ---
  reset(); plan['typhoon:typhoon-asr-realtime'] = 'empty';
  let r = await ai.transcribe({ feature: 'voice', input: async () => ({ file: 'x' }) });
  assert(r.provider === 'openai' && r.text === 'กาแฟ 60' && calls.length === 2, 'an empty Typhoon transcript falls through to OpenAI');
  reset();
  r = await ai.transcribe({ feature: 'voice', input: async (p) => (p === 'typhoon' ? null : { file: 'x' }) });
  assert(r.provider === 'openai' && calls.length === 1 && calls[0].provider === 'openai', 'audio Typhoon cannot take (webm) skips it');
  reset();
  r = await ai.transcribe({ feature: 'voice', input: async () => ({ file: 'x' }) });
  assert(r.provider === 'typhoon', 'Typhoon answers voice first');

  // --- Retryable ---
  assert(ai.retryable(fail(500)) && ai.retryable(fail(429)) && !ai.retryable(fail(401)) && ai.retryable(new Error('fetch failed')), 'retryable: 5xx, 429, network; not 401');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); console.log('FAIL: crashed'); process.exit(1); });
