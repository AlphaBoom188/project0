// Which model does each AI task, in order of preference (owner 2026-12-03).
// aiCall tries the list top to bottom: a timeout, a 5xx/429, a network error
// or a reply that isn't the JSON asked for moves to the next entry. Code still
// validates every answer (validAmount, validDate, cleanText, schemas).
//
// Override one task: AI_ROUTE_<TASK>=provider:model[,provider:model...]
//   e.g. AI_ROUTE_CATEGORIZE=openai:gpt-5.4-nano,openai:gpt-4o-mini
// Defaults (owner-approved 2026-12-04 from scripts/ai-route-eval.js, results
// in docs/PRODUCTION.md): the cheapest model that matched gpt-4o-mini on the
// task's fixtures, with gpt-4o-mini kept as the fallback.
const DEFAULT_ROUTES = {
  vision: ['openai:gpt-4.1-mini', 'openai:gpt-4o-mini'], // receipt, slip, 50 ทวิ, chat screenshot, bill items: same 6/6, about 1/3 the cost
  text_parse: ['openai:gpt-5-nano', 'openai:gpt-4o-mini'], // "กาแฟ 60" the local parser couldn't read
  categorize: ['openai:gpt-4o-mini'], // the nano models missed cases
  statement_categories: ['openai:gpt-5-nano', 'openai:gpt-4o-mini'],
  forward: ['openai:gpt-5-nano', 'openai:gpt-4o-mini'], // forwarded chats
  voice: ['typhoon:typhoon-asr-realtime', 'openai:gpt-4o-mini-transcribe'],
  reminder_parse: ['openai:gpt-4o-mini'], // gpt-5-nano missed dates; gpt-5.4-nano matched but costs more
  persona: ['openai:gpt-4o-mini'], // optional small-talk reply (PERSONA_AI=on)
};
const TASKS = Object.keys(DEFAULT_ROUTES);

// Feature names recorded in ai_usage -> task.
const FEATURE_TASK = {
  receipt: 'vision', slip: 'vision', tax_50tawi: 'vision', forward_image: 'vision', bill_items: 'vision',
  text_parse: 'text_parse', categorize: 'categorize', statement_categories: 'statement_categories',
  forward: 'forward', voice: 'voice', reminder_parse: 'reminder_parse', persona: 'persona',
};
const taskFor = (feature) => FEATURE_TASK[String(feature || '').replace(/:(low|high)$/, '')] || null;

const parseEntry = (s) => {
  const m = /^\s*([a-z0-9_-]+):(.+?)\s*$/i.exec(s);
  return m ? { provider: m[1].toLowerCase(), model: m[2] } : null;
};

// -> [{ provider, model }] for a task (env override first, then the default).
function routeFor(task, env = process.env) {
  const override = task && env[`AI_ROUTE_${task.toUpperCase()}`];
  const list = override ? override.split(',') : DEFAULT_ROUTES[task] || DEFAULT_ROUTES.text_parse;
  const parsed = list.map(parseEntry).filter(Boolean);
  if (override && !parsed.length) console.warn(`[ai] AI_ROUTE_${task.toUpperCase()} has no valid provider:model; using the default`);
  return parsed.length ? parsed : (DEFAULT_ROUTES[task] || DEFAULT_ROUTES.text_parse).map(parseEntry);
}

module.exports = { DEFAULT_ROUTES, TASKS, FEATURE_TASK, taskFor, routeFor, parseEntry };
