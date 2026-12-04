#!/usr/bin/env node
// Model-routing evaluation (paid, a few cents): runs each AI task's real
// service code on synthetic fixtures under every candidate route and prints
// accuracy, latency and cost per candidate. Results go in docs/PRODUCTION.md
// (Model routing). A candidate replaces the default only when it matches the
// current model's accuracy on its task and costs less.
//
//   node scripts/ai-route-eval.js                 every task
//   node scripts/ai-route-eval.js categorize voice   some tasks
//   --runs 2                                      repeat each case (default 1)
//
// Needs the backend on TEST_BASE_URL / PORT (creates and erases one test_ user
// for the preset categories). Sends only synthetic fixtures to the providers.
require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
process.env.AI_USAGE = 'off'; // don't fill ai_usage with eval rows
const path = require('path');
const fs = require('fs');
const BACKEND = path.join(__dirname, '..');
const FIXTURES = path.join(BACKEND, 'tests/fixtures');
const BASE = process.env.TEST_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
const { PROVIDERS } = require('../services/aiProviders');
const { cost } = require('../jobs/aiUsage');

const args = process.argv.slice(2);
const runsArg = args.indexOf('--runs');
const RUNS = runsArg >= 0 ? Number(args[runsArg + 1]) || 1 : 1;
const only = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--runs');

// Count tokens per call by wrapping each provider's client.
let meter = { prompt: 0, completion: 0, seconds: 0 };
for (const p of Object.values(PROVIDERS)) {
  const make = p.client;
  p.client = (timeout) => {
    const c = make(timeout);
    if (c.__metered) return c;
    const create = c.chat.completions.create.bind(c.chat.completions);
    c.chat.completions.create = async (params) => {
      const r = await create(params);
      meter.prompt += (r.usage && r.usage.prompt_tokens) || 0;
      meter.completion += (r.usage && r.usage.completion_tokens) || 0;
      return r;
    };
    c.__metered = true;
    return c;
  };
}

// gpt-4.1-nano was retired (404, Dec 2026). Typhoon chat is Qwen3-based on a
// free API that collects usage data: measured, but not eligible for user text
// under the owner's rule (no retention for Qwen-derived models).
const TEXT = ['openai:gpt-4o-mini', 'openai:gpt-5-nano', 'openai:gpt-5.4-nano', 'openai:gpt-4.1-mini', 'typhoon:typhoon-v2.5-30b-a3b-instruct'];
const VISION = ['openai:gpt-4o-mini', 'openai:gpt-5-nano', 'openai:gpt-5.4-nano', 'openai:gpt-4.1-mini'];
const VOICE = ['typhoon:typhoon-asr-realtime', 'openai:gpt-4o-mini-transcribe'];
const U = `test_routeeval_${Date.now().toString(36)}`;
const NOW = new Date('2026-11-20T04:41:00Z'); // Fri 20 Nov 2026 11:41 Bangkok
const bkk = (d) => (d ? new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : null);

function tasks(ctx) {
  const { parseExpenseText } = require('../services/textExpenseParser');
  const { llmMatch } = require('../services/autoCategorize');
  const { parseReminderText } = require('../services/reminderParser');
  const forward = require('../services/forwardExtract');
  const { categorizeKeys } = require('../services/statementImport');
  const { extractSlipFromImage } = require('../services/receiptExtraction');
  const { read50Tawi } = require('../services/tax/taxDocuments');
  const { transcribeVoice } = require('../services/voiceTranscription');
  const cat = (r) => r && r.name;
  return {
    text_parse: { candidates: TEXT, cases: [
      ['ไปกินชาบูกับเพื่อนมา หมดไปสี่ร้อยห้าสิบ', async () => { const r = await parseExpenseText(U, 'ไปกินชาบูกับเพื่อนมา หมดไปสี่ร้อยห้าสิบ'); return r.isExpense && r.amount === 450 && r.suggestedCategoryName === 'Food'; }],
      ['paid the electricity bill, it came to 1,280 baht', async () => { const r = await parseExpenseText(U, 'paid the electricity bill, it came to 1,280 baht'); return r.isExpense && r.amount === 1280 && r.suggestedCategoryName === 'Utilities'; }],
      ['ซื้อเสื้อให้แม่ สามร้อยห้าสิบบาท', async () => { const r = await parseExpenseText(U, 'ซื้อเสื้อให้แม่ สามร้อยห้าสิบบาท'); return r.isExpense && r.amount === 350; }],
      ['taxi from the airport, four hundred', async () => { const r = await parseExpenseText(U, 'taxi from the airport, four hundred'); return r.isExpense && r.amount === 400 && r.suggestedCategoryName === 'Transport'; }],
      ['สวัสดีครับ วันนี้อากาศดีจัง', async () => { const r = await parseExpenseText(U, 'สวัสดีครับ วันนี้อากาศดีจัง'); return !r.isExpense; }],
    ] },
    categorize: { candidates: TEXT, cases: [
      ['ค่าตัดผม', 'Others'], ['เติมเงินมือถือ AIS', 'Telecom'], ['ค่าห้องพักโรงแรมเชียงใหม่', 'Accommodation'], ['Grab ไปออฟฟิศ', 'Transport'],
      ['ข้าวมันไก่ประตูน้ำ', 'Food'], ['ซื้อรองเท้าวิ่ง', 'Shopping'], ['ค่าน้ำประปา', 'Utilities'], ['Netflix monthly', 'Others'],
    ].map(([d, want]) => [d, async () => { const r = await llmMatch(ctx.categories, d, `${U}:${Math.random()}`); /* fresh cache key */ return cat(r) === want || (want === 'Others' && ['Others', 'Shopping'].includes(cat(r))); }]) },
    statement_categories: { candidates: TEXT, cases: [
      [['TOPS SUPERMARKET SUKHUMVIT', 'MRT BLUE LINE', 'TRUE MOVE H PAYMENT', 'METROPOLITAN ELECTRICITY'], ['Food', 'Transport', 'Telecom', 'Utilities']],
      [['STARBUCKS SIAM PARAGON', 'SHOPEE PAY *UNIQLO', 'AGODA HOTEL BOOKING', 'BOLT RIDE'], ['Food', 'Shopping', 'Accommodation', 'Transport']],
    ].map(([keys, want]) => [keys.join(' | '), async () => { const m = await categorizeKeys(keys, ctx.categories); return keys.filter((k, i) => (m.get(k) || {}).name === want[i]).length >= keys.length - 1; }]) },
    reminder_parse: { candidates: TEXT, cases: [ // phrasings the local parser can't read (each needs the model)
      ['ช่วยเตือนให้ไปรับลูกที่โรงเรียนตอนสี่โมงครึ่งเย็นวันพรุ่งนี้หน่อย', (r) => r.isReminder && bkk(r.remindAt) === '2026-11-21 16:30' && r.title.includes('ลูก')],
      ['next tuesday at 3pm remind me about the dentist', (r) => r.isReminder && bkk(r.remindAt) === '2026-11-24 15:00' && /dentist/i.test(r.title)],
      ['เตือนส่งรายงานทุกวันจันทร์แปดโมงเช้า', (r) => r.isReminder && r.repeat === 'weekly' && bkk(r.remindAt) === '2026-11-23 08:00'],
      ['อย่าลืมจ่ายค่าบัตรเครดิตวันที่ 25 นี้นะ', (r) => r.isReminder && String(bkk(r.remindAt)).startsWith('2026-11-25') && r.title.includes('บัตร')],
      ['remind me in two hours to call mom', (r) => r.isReminder && bkk(r.remindAt) === '2026-11-20 13:41' && /mom/i.test(r.title)],
    ].map(([t, check]) => [t, async () => check(await parseReminderText(t, NOW))]) },
    forward: { candidates: TEXT, cases: [
      ['Ann: เมื่อกี้ออกค่าแท็กซี่ให้ก่อนนะ 180\nQA: โอเค เดี๋ยวโอนคืน\nAnn: พรุ่งนี้ 10 โมงประชุมที่ออฟฟิศด้วย', async (t) => {
        const r = await forward.extractFromText(U, t, forward.looksForwarded(t), { me: 'QA', now: NOW });
        return r.items.some((i) => Number(i.amount) === 180) && r.items.length >= 1;
      }],
      ['Bo: ข้าวเที่ยงวันนี้ 120 นะ\nQA: ok\nBo: แล้วก็กาแฟ 65', async (t) => {
        const r = await forward.extractFromText(U, t, forward.looksForwarded(t), { me: 'QA', now: NOW });
        return r.items.some((i) => Number(i.amount) === 120 || Number(i.amount) === 185);
      }],
    ].map(([t, fn]) => [t.split('\n')[0], () => fn(t)]) },
    vision: { candidates: VISION, cases: [
      ['synthetic e-slip ฿1,250', async () => { const x = await extractSlipFromImage(ctx.slip); return x.is_slip && x.amount === 1250 && x.date === '2026-11-20' && x.time === '18:45'; }],
      ['synthetic 50 ทวิ', async () => { const x = await read50Tawi(ctx.tawi); return x && x.is_50tawi !== false && Number(x.income || x.amount || (x.incomes && x.incomes[0] && x.incomes[0].amount)) > 0; }],
      ['shop receipt is not a slip', async () => { const x = await extractSlipFromImage(ctx.receipt); return x.is_slip === false; }],
    ] },
    voice: { candidates: VOICE, cases: [
      ['กาแฟ 120 (m4a)', async () => { const r = await transcribeVoice(ctx.m4a, { mimeType: 'audio/mp4', seconds: 2 }); return /กาแฟ/.test(r.text) && /120|ร้อยยี่สิบ/.test(r.text); }],
    ] },
  };
}

(async () => {
  const health = await fetch(`${BASE}/health`).catch(() => null);
  if (!health || !health.ok) { console.error(`Backend not reachable at ${BASE}`); process.exit(1); }
  await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ line_user_id: U, display_name: 'Route eval' }) });
  const ctx = {};
  try {
    ctx.categories = (await (await fetch(`${BASE}/api/categories/${U}?type=expense`)).json()).categories;
    ctx.slip = await require(`${FIXTURES}/slip.js`).buildSlip();
    ctx.tawi = await require(`${FIXTURES}/tawi50.js`).build50Tawi();
    ctx.receipt = fs.readFileSync(`${FIXTURES}/receipt.jpg`).toString('base64');
    ctx.m4a = fs.readFileSync(`${FIXTURES}/voice_coffee_120_th.m4a`);
    const all = tasks(ctx);
    const results = [];
    for (const [task, spec] of Object.entries(all)) {
      if (only.length && !only.includes(task)) continue;
      for (const cand of spec.candidates) {
        process.env[`AI_ROUTE_${task.toUpperCase()}`] = cand; // single entry: no fallback hides a miss
        let pass = 0;
        let n = 0;
        let ms = 0;
        let errors = 0;
        meter = { prompt: 0, completion: 0, seconds: 0 };
        const misses = [];
        for (let k = 0; k < RUNS; k += 1) {
          for (const [label, run] of spec.cases) {
            n += 1;
            const t0 = Date.now();
            let ok = false;
            try { ok = Boolean(await run()); } catch (e) { errors += 1; misses.push(`${label} (error: ${String(e.status || e.message).slice(0, 60)})`); }
            ms += Date.now() - t0;
            if (ok) pass += 1; else if (!misses.some((m) => m.startsWith(label))) misses.push(label);
          }
        }
        const [provider, model] = cand.split(/:(.+)/);
        const usd = task === 'voice' ? cost({ provider, model, audio_seconds: 2 * n }) : cost({ provider, model, prompt_tokens: meter.prompt, completion_tokens: meter.completion });
        results.push({ task, candidate: cand, pass, n, avgMs: Math.round(ms / n), usdPer1k: (usd / n) * 1000, errors, misses });
        console.log(`${task.padEnd(21)} ${cand.padEnd(42)} ${pass}/${n}  ${String(Math.round(ms / n)).padStart(5)} ms  $${((usd / n) * 1000).toFixed(3)}/1k${misses.length ? `  missed: ${misses.join('; ')}` : ''}`);
      }
      delete process.env[`AI_ROUTE_${task.toUpperCase()}`];
    }
    const out = path.join(BACKEND, 'tests/.output/ai-route-eval.json');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), runs: RUNS, results }, null, 2));
    console.log(`\nSaved ${out}`);
  } finally {
    await fetch(`${BASE}/api/users/${U}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) });
  }
})().catch((e) => { console.error(e); process.exit(1); });
