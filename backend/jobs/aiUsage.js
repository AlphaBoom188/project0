const cron = require('node-cron');
const supabase = require('../config/supabase');
const { getBangkokYmd } = require('../services/bangkokDay');
const { runOnce, alert } = require('../services/opsAgent');

// AI cost and LINE quota watch (MUEK_VOICE_AND_GUARDRAILS.md section 10), 06:00
// Bangkok daily:
//   - totals yesterday's ai_usage per feature (tokens -> estimated USD);
//   - alerts the owner (ops agent) when yesterday cost 2x the 7-day average;
//   - projects this month's LINE pushes and warns past 80% of the quota
//     (LINE_MONTHLY_QUOTA, default 300 for the free plan);
//   - deletes ai_usage rows older than 30 days (privacy page retention).
// Before migration 030 the table is missing and the job does nothing.
// List prices per 1M tokens (input / output), for estimates only. Keyed by
// provider:model (OpenAI also by bare model). Typhoon's hosted API is a free
// beta. Transcription is billed per audio minute. Unknown models are priced
// as gpt-4o-mini and flagged on the dashboard.
const PRICE = {
  'openai:gpt-4o-mini': [0.15, 0.6], 'openai:gpt-4.1-nano': [0.1, 0.4], 'openai:gpt-4.1-mini': [0.4, 1.6],
  'openai:gpt-5-nano': [0.05, 0.4], 'openai:gpt-5-mini': [0.25, 2], 'openai:gpt-5.4-nano': [0.2, 1.25], 'openai:gpt-5.4-mini': [0.75, 4.5],
  'typhoon:typhoon-v2.5-30b-a3b-instruct': [0, 0], 'typhoon:typhoon-asr-realtime': [0, 0],
};
const PER_AUDIO_MINUTE = { 'openai:gpt-4o-mini-transcribe': 0.003, 'openai:gpt-4o-transcribe': 0.006, 'typhoon:typhoon-asr-realtime': 0 };
// "typhoon:model" in model (before migration 037) or a provider column.
function modelKey(r) {
  const m = String(r.model || '');
  if (m.includes(':')) return m;
  return `${r.provider || 'openai'}:${m}`;
}
const priced = (r) => modelKey(r) in PRICE || modelKey(r) in PER_AUDIO_MINUTE;
function cost(r) {
  const key = modelKey(r);
  if (key in PER_AUDIO_MINUTE) return ((r.audio_seconds || 0) / 60) * PER_AUDIO_MINUTE[key];
  const [i, o] = PRICE[key] || PRICE['openai:gpt-4o-mini'];
  return ((r.prompt_tokens || 0) * i + (r.completion_tokens || 0) * o) / 1e6;
}

async function rows(fromISO, toISO) {
  const out = [];
  for (let page = 0; page < 50; page += 1) {
    const { data, error } = await supabase.from('ai_usage').select('*')
      .gte('created_at', fromISO).lt('created_at', toISO).order('id').range(page * 1000, page * 1000 + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

async function runAiUsage({ now = new Date(), notify } = {}) {
  const dayMs = 86400000;
  const today0 = new Date(`${getBangkokYmd(now)}T00:00:00+07:00`);
  let week;
  try {
    week = await rows(new Date(today0 - 8 * dayMs).toISOString(), today0.toISOString());
  } catch (error) {
    if (/ai_usage|schema cache|does not exist|PGRST205|42P01/i.test(`${error.code} ${error.message}`)) return { skipped: 'no ai_usage table' };
    throw error;
  }
  const yStart = today0 - dayMs;
  const ai = week.filter((r) => r.feature !== 'push' && !String(r.feature || '').startsWith('voice_step:'));
  const yesterday = ai.filter((r) => new Date(r.created_at) >= yStart);
  const before = ai.filter((r) => new Date(r.created_at) < yStart);
  const byFeature = {};
  for (const r of yesterday) {
    const f = (byFeature[r.feature] ||= { calls: 0, tokens: 0, usd: 0 });
    f.calls += 1; f.tokens += r.prompt_tokens + r.completion_tokens; f.usd += cost(r);
  }
  const yUsd = yesterday.reduce((s, r) => s + cost(r), 0);
  const avgUsd = before.reduce((s, r) => s + cost(r), 0) / 7;
  const result = { yesterdayUsd: Math.round(yUsd * 10000) / 10000, avgUsd: Math.round(avgUsd * 10000) / 10000, byFeature };
  if (avgUsd > 0.01 && yUsd > 2 * avgUsd) {
    const top = Object.entries(byFeature).sort((a, b) => b[1].usd - a[1].usd).slice(0, 3).map(([f, v]) => `${f} $${v.usd.toFixed(3)} (${v.calls} calls)`).join(', ');
    result.alert = await alert({ key: `ai-cost:${getBangkokYmd(now)}`, severity: 'warning', title: 'AI cost doubled', summary: `Yesterday about $${yUsd.toFixed(2)} vs $${avgUsd.toFixed(2)} a day last week. Top: ${top}. Kill switch: AI=off.` }, notify ? { notify } : {});
  }

  // LINE pushes this month, projected to month end.
  const monthStart = new Date(`${getBangkokYmd(now).slice(0, 7)}-01T00:00:00+07:00`);
  const { data: pushRows } = await supabase.from('ai_usage').select('completion_tokens').eq('feature', 'push').gte('created_at', monthStart.toISOString()).limit(100000);
  const pushes = (pushRows || []).reduce((s, r) => s + (r.completion_tokens || 1), 0);
  const elapsed = Math.max(1, (now - monthStart) / dayMs);
  const days = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 2, 0)).getUTCDate();
  const projected = Math.round((pushes / elapsed) * days);
  const quota = Number(process.env.LINE_MONTHLY_QUOTA) || 300;
  result.pushes = { soFar: pushes, projected, quota };
  if (projected > 0.8 * quota) {
    result.quotaAlert = await alert({ key: `line-quota:${getBangkokYmd(now).slice(0, 7)}`, severity: 'warning', title: 'LINE message quota', summary: `${pushes} pushes so far this month, about ${projected} by month end against a quota of ${quota}.` }, notify ? { notify } : {});
  }

  // 30-day retention.
  await supabase.from('ai_usage').delete().lt('created_at', new Date(now - 30 * dayMs).toISOString());
  return result;
}

function startAiUsageJob() {
  cron.schedule('0 6 * * *', () => runOnce('aiUsage', getBangkokYmd(), async () => JSON.stringify(await runAiUsage())), { timezone: 'Asia/Bangkok' });
  console.log('[ai-usage] scheduled for 06:00 Asia/Bangkok');
}

module.exports = { modelKey, priced, startAiUsageJob, runAiUsage, cost };
