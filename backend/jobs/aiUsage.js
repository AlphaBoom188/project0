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
// gpt-4o-mini list prices per 1M tokens (input / output), for estimates only.
const PRICE = { 'gpt-4o-mini': [0.15, 0.6], 'gpt-4o-mini-transcribe': [1.25, 5] };
const cost = (r) => { const [i, o] = PRICE[r.model] || PRICE['gpt-4o-mini']; return (r.prompt_tokens * i + r.completion_tokens * o) / 1e6; };

async function rows(fromISO, toISO) {
  const out = [];
  for (let page = 0; page < 50; page += 1) {
    const { data, error } = await supabase.from('ai_usage').select('feature, model, prompt_tokens, completion_tokens, created_at')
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
  const ai = week.filter((r) => r.feature !== 'push');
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

module.exports = { startAiUsageJob, runAiUsage, cost };
