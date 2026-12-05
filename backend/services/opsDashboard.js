// Ops dashboard for the owner (LIFF Account › Ops, OWNER_LINE_USER_ID only):
// errors (error_events), alerts (ops_alerts), scheduled jobs (job_runs), AI
// cost per feature and per day and LINE pushes (ai_usage, migration 030),
// users. Counts and short error texts only: no message content is stored
// anywhere this reads from. Every part degrades to null when its table is
// missing, so one missing migration doesn't blank the page.
const supabase = require('../config/supabase');
const { getBangkokYmd } = require('./bangkokDay');
const { cost, modelKey, priced } = require('../jobs/aiUsage');
const { taskFor } = require('./aiRoutes');

const DAY = 86400000;
const safe = async (fn) => { try { return await fn(); } catch (error) { return { error: error.message }; } };

async function allRows(query, max = 20000) {
  const out = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await query().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

// Pure: ai_usage rows -> per-day and per-feature totals, pushes, today.
function summarizeUsage(rows, { now = new Date(), days = 7, quota = 300 } = {}) {
  const today = getBangkokYmd(now);
  const dayKeys = [];
  for (let i = days - 1; i >= 0; i -= 1) dayKeys.push(getBangkokYmd(new Date(now.getTime() - i * DAY)));
  const byDay = Object.fromEntries(dayKeys.map((d) => [d, { day: d, calls: 0, tokens: 0, usd: 0, pushes: 0 }]));
  const byFeature = {};
  const byTaskModel = {};
  const month = today.slice(0, 7);
  let pushesMonth = 0;
  for (const r of rows) {
    const d = getBangkokYmd(new Date(r.created_at));
    if (r.feature === 'push') {
      const n = r.completion_tokens || 1;
      if (d.startsWith(month)) pushesMonth += n;
      if (byDay[d]) byDay[d].pushes += n;
      continue;
    }
    if (String(r.feature || '').startsWith('voice_step:')) continue; // timings, not AI cost
    if (!byDay[d]) continue;
    const usd = cost(r);
    const tokens = (r.prompt_tokens || 0) + (r.completion_tokens || 0);
    Object.assign(byDay[d], { calls: byDay[d].calls + 1, tokens: byDay[d].tokens + tokens, usd: byDay[d].usd + usd });
    const key = String(r.feature || 'other').replace(/:(low|high)$/, '');
    const f = (byFeature[key] ||= { feature: key, calls: 0, tokens: 0, usd: 0, failed: 0 });
    f.calls += 1; f.tokens += tokens; f.usd += usd; if (r.ok === false) f.failed += 1;
    // Cost per task per model (model routing): failed attempts count too, they cost tokens.
    const tm = `${taskFor(r.feature) || key}|${modelKey(r)}`;
    const t = (byTaskModel[tm] ||= { task: taskFor(r.feature) || key, model: modelKey(r), calls: 0, failed: 0, tokens: 0, usd: 0, ms: 0, estimated: !priced(r) });
    t.calls += 1; t.tokens += tokens; t.usd += usd; t.ms += r.ms || 0; if (r.ok === false) t.failed += 1;
  }
  const round = (x) => Math.round(x * 10000) / 10000;
  const list = dayKeys.map((d) => ({ ...byDay[d], usd: round(byDay[d].usd) }));
  const monthStart = new Date(`${month}-01T00:00:00+07:00`);
  const elapsed = Math.max(1, (now - monthStart) / DAY);
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    days: list,
    features: Object.values(byFeature).map((f) => ({ ...f, usd: round(f.usd) })).sort((a, b) => b.usd - a.usd),
    models: Object.values(byTaskModel).map((t) => ({ task: t.task, model: t.model, calls: t.calls, failed: t.failed, tokens: t.tokens, usd: round(t.usd), usd_per_call: round(t.usd / t.calls), avg_ms: Math.round(t.ms / t.calls), estimated: t.estimated }))
      .sort((a, b) => a.task.localeCompare(b.task) || b.calls - a.calls),
    weekUsd: round(list.reduce((s, d) => s + d.usd, 0)),
    todayUsd: list[list.length - 1].usd,
    pushes: { month: pushesMonth, projected: Math.round((pushesMonth / elapsed) * daysInMonth), quota },
  };
}

// Pure: job_runs rows (newest first) -> one line per job.
function summarizeJobs(rows, now = new Date()) {
  const jobs = {};
  for (const r of rows) {
    const j = (jobs[r.job] ||= { job: r.job, last: null, failures7d: 0, runs7d: 0 });
    if (!j.last) j.last = { slot: r.slot, started_at: r.started_at, finished_at: r.finished_at, ok: r.ok };
    if (now - new Date(r.started_at) < 7 * DAY) { j.runs7d += 1; if (r.ok === false) j.failures7d += 1; }
  }
  return Object.values(jobs).sort((a, b) => (b.failures7d - a.failures7d) || a.job.localeCompare(b.job));
}

async function loadDashboard({ now = new Date() } = {}) {
  const since7 = new Date(now.getTime() - 7 * DAY).toISOString();
  const since1 = new Date(now.getTime() - DAY).toISOString();
  const monthStart = new Date(`${getBangkokYmd(now).slice(0, 7)}-01T00:00:00+07:00`);
  const usageFrom = new Date(Math.min(monthStart.getTime(), now.getTime() - 7 * DAY)).toISOString();
  const quota = Number(process.env.LINE_MONTHLY_QUOTA) || 300;

  const [errors, alerts, jobs, usage, users] = await Promise.all([
    safe(async () => {
      const { data, error } = await supabase.from('error_events').select('source, message, count, window_count, last_seen, first_seen, status').gte('last_seen', since7).order('last_seen', { ascending: false }).limit(200);
      if (error) throw error;
      return {
        last24h: data.filter((e) => e.last_seen >= since1).length,
        last7d: data.length,
        top: data.slice(0, 12).map((e) => ({ source: e.source, message: String(e.message || '').slice(0, 160), count: e.count, last_seen: e.last_seen, status: e.status })),
      };
    }),
    safe(async () => {
      const { data, error } = await supabase.from('ops_alerts').select('key, severity, summary, sent_at, delivered').order('sent_at', { ascending: false }).limit(10);
      if (error) throw error;
      return data.map((a) => ({ ...a, summary: String(a.summary || '').slice(0, 240) }));
    }),
    safe(async () => {
      const { data, error } = await supabase.from('job_runs').select('job, slot, started_at, finished_at, ok').order('started_at', { ascending: false }).limit(500);
      if (error) throw error;
      return summarizeJobs(data, now);
    }),
    safe(async () => {
      const rows = await allRows(() => supabase.from('ai_usage').select('*').gte('created_at', usageFrom).order('id'));
      return summarizeUsage(rows, { now, quota });
    }),
    safe(async () => {
      const [all, active] = await Promise.all([
        supabase.from('users').select('line_user_id', { count: 'exact', head: true }).not('line_user_id', 'like', 'test\\_%'),
        supabase.from('transactions').select('line_user_id').gte('created_at', since7).not('line_user_id', 'like', 'test\\_%').limit(5000),
      ]);
      if (all.error) throw all.error;
      return { total: all.count, active7d: new Set((active.data || []).map((t) => t.line_user_id)).size };
    }),
  ]);

  return {
    at: now.toISOString(),
    server: { uptime_s: Math.round(process.uptime()), node: process.version, ai: String(process.env.AI || '').toLowerCase() === 'off' ? 'off' : 'on', cron: process.env.DISABLE_CRON === '1' ? 'off' : 'on' },
    errors, alerts, jobs, usage, users,
  };
}

const isOwner = (lineUserId) => Boolean(process.env.OWNER_LINE_USER_ID) && lineUserId === process.env.OWNER_LINE_USER_ID;

module.exports = { loadDashboard, summarizeUsage, summarizeJobs, isOwner };
