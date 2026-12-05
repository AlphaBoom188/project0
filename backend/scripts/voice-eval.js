#!/usr/bin/env node
// Voice provider comparison (paid, cents): runs the synthetic Thai clips in
// tests/fixtures/voice/ (made with macOS `say -v Kanya`) through
// transcribeVoice with each provider alone, N runs each, and prints accuracy
// (amount and key word right after localParse) and p50/p90 ms end to end
// (WAV conversion included for Typhoon). Sends only these synthetic clips.
//   node scripts/voice-eval.js [--runs 3]
require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
process.env.AI_USAGE = 'off';
const fs = require('fs');
const path = require('path');
const { transcribeVoice } = require('../services/voiceTranscription');
const { localParse } = require('../services/textExpenseParser');

const DIR = path.join(__dirname, '../tests/fixtures/voice');
const CLIPS = [
  ['coffee_60', 60, 'กาแฟ'], ['chicken_rice_50', 50, 'ข้าวมันไก่'], ['taxi_250', 250, 'แท็กซี่'], ['electric_1280', 1280, 'ค่าไฟ'],
  ['bubble_tea_45', 45, 'ชานมไข่มุก'], ['fuel_500', 500, 'น้ำมัน'], ['book_350', 350, 'หนังสือ'], ['reminder_meeting', null, 'เตือน'],
];
const PROVIDERS = { typhoon: 'typhoon-asr-realtime', openai: 'gpt-4o-mini-transcribe' };
const i = process.argv.indexOf('--runs');
const RUNS = i >= 0 ? Number(process.argv[i + 1]) || 3 : 3;
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : null; };

(async () => {
  for (const [provider, model] of Object.entries(PROVIDERS)) {
    const times = [];
    let right = 0;
    let n = 0;
    let errors = 0;
    const misses = [];
    for (const [name, amount, key] of CLIPS) {
      const audio = fs.readFileSync(path.join(DIR, `${name}.m4a`));
      for (let r = 0; r < RUNS; r++) {
        n += 1;
        const t0 = Date.now();
        try {
          const out = await transcribeVoice(audio, { mimeType: 'audio/mp4', seconds: 3, route: [{ provider, model }] });
          times.push(Date.now() - t0);
          const lp = localParse(out.text);
          const ok = amount === null ? out.text.includes(key) : Boolean(lp && lp.amount === amount && out.text.includes(key));
          if (ok) right += 1; else misses.push(`${name}: "${out.text}"`);
        } catch (e) {
          errors += 1;
          misses.push(`${name}: error ${e.message}`);
        }
      }
    }
    console.log(`${provider}:${model}  accuracy ${right}/${n}  errors ${errors}  p50 ${pct(times, 0.5)} ms  p90 ${pct(times, 0.9)} ms  mean ${Math.round(times.reduce((a, b) => a + b, 0) / (times.length || 1))} ms`);
    for (const m of [...new Set(misses)]) console.log(`   miss  ${m}`);
  }
})();
