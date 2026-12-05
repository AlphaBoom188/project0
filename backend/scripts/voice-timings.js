#!/usr/bin/env node
// p50 / p90 per step over the last 20 LINE voice messages (test_ users left
// out), from the ai_usage rows `voice_step:*` (counts only, written by
// controllers/lineWebhookController.js). "other" = total minus the steps
// (DB reads, saving the entry, building the card).
//   node scripts/voice-timings.js [--last 20]
require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
const supabase = require('../config/supabase');

const i = process.argv.indexOf('--last');
const LAST = i >= 0 ? Number(process.argv[i + 1]) || 20 : 20;
const STEPS = ['download', 'convert', 'stt', 'parse', 'reply', 'total'];
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : null; };

(async () => {
  const { data: totals, error } = await supabase.from('ai_usage').select('line_user_id, ms, created_at')
    .eq('feature', 'voice_step:total').not('line_user_id', 'like', 'test\\_%').order('created_at', { ascending: false }).limit(LAST);
  if (error) { console.error(error.message); process.exit(1); }
  if (!totals || !totals.length) { console.log('No voice messages recorded yet.'); return; }
  const since = totals[totals.length - 1].created_at;
  const { data: rows } = await supabase.from('ai_usage').select('feature, line_user_id, ms, created_at')
    .like('feature', 'voice_step:%').not('line_user_id', 'like', 'test\\_%').gte('created_at', new Date(new Date(since).getTime() - 60000).toISOString()).limit(2000);
  const by = Object.fromEntries(STEPS.map((s) => [s, []]));
  for (const r of rows || []) { const s = r.feature.slice('voice_step:'.length); if (by[s]) by[s].push(r.ms); }
  const other = [];
  for (const t of totals) {
    const mine = (rows || []).filter((r) => r.line_user_id === t.line_user_id && r.feature !== 'voice_step:total' && Math.abs(new Date(r.created_at) - new Date(t.created_at)) < 60000);
    other.push(Math.max(0, t.ms - mine.reduce((s, r) => s + r.ms, 0)));
  }
  console.log(`last ${totals.length} voice messages (ms)`);
  for (const s of STEPS) console.log(`${s.padEnd(9)} n=${String(by[s].length).padEnd(3)} p50 ${pct(by[s], 0.5) ?? '-'}  p90 ${pct(by[s], 0.9) ?? '-'}`);
  console.log(`${'other'.padEnd(9)} n=${String(other.length).padEnd(3)} p50 ${pct(other, 0.5)}  p90 ${pct(other, 0.9)}`);
})();
