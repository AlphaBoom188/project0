// AI providers behind services/aiCall.js. Each one is OpenAI-compatible over
// HTTP and says what it can do; aiCall picks one from the route table
// (services/aiRoutes.js) and falls back down the list.
//
// Adding a provider: an entry here with { name, configured(), client(timeout),
// can: { chat, vision, transcribe }, jsonMode, prepareAudio? }, its prices in
// jobs/aiUsage.js, and a row in privacy.html / privacy-th.html if it will
// receive user text, images or audio. Rule (owner 2026-12-03): no DeepSeek or
// Qwen hosted APIs (data stored in China); their open models only when hosted
// outside China with no data retention.
//
// AI_PROVIDER_<NAME>=off turns one provider off (AI=off still turns off all).
const OpenAI = require('openai');

const clients = new Map();
const cached = (key, make) => { if (!clients.has(key)) clients.set(key, make()); return clients.get(key); };

const PROVIDERS = {
  openai: {
    name: 'openai',
    configured: () => Boolean(process.env.OPENAI_API_KEY),
    client: (timeout) => cached(`openai:${timeout}:${process.env.OPENAI_API_KEY}`, () => new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout })),
    can: { chat: true, vision: true, transcribe: true },
    jsonMode: true, // response_format json_object
    // GPT-5 family and o-series are reasoning models: max_completion_tokens
    // (reasoning counts against it, so give it room) and the lowest effort.
    params(model, p) {
      if (!/^(gpt-5|o\d)/.test(model)) return p;
      const { max_tokens: maxTokens, ...rest } = p;
      const effort = /^gpt-5(-mini|-nano)?$/.test(model) ? 'minimal' : /^gpt-5\.\d/.test(model) ? 'none' : 'low';
      return { ...rest, max_completion_tokens: Math.max(maxTokens * 4, 512), reasoning_effort: effort };
    },
  },
  // Typhoon (SCB 10X, Thai-first; hosted in Thailand/Singapore). The hosted API
  // is a free beta that may collect usage data: ASR is in use for voice;
  // chat is a candidate for Thai text tasks (see docs/PRODUCTION.md results).
  typhoon: {
    name: 'typhoon',
    configured: () => Boolean(process.env.TYPHOON_API_KEY),
    client: (timeout) => cached(`typhoon:${timeout}:${process.env.TYPHOON_API_KEY}`, () => new OpenAI({ apiKey: process.env.TYPHOON_API_KEY, baseURL: 'https://api.opentyphoon.ai/v1', timeout, maxRetries: 0 })),
    can: { chat: true, vision: false, transcribe: true },
    jsonMode: false, // asked for JSON in the prompt; parseJson strips code fences
  },
};

const providerOff = (name) => String(process.env[`AI_PROVIDER_${name.toUpperCase()}`] || '').toLowerCase() === 'off';

function usable(name, need) {
  const p = PROVIDERS[name];
  return Boolean(p && !providerOff(name) && p.configured() && p.can[need]);
}

module.exports = { PROVIDERS, providerOff, usable };
