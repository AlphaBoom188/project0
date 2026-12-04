// Ops dashboard (owner only: Account › Ops dashboard; GET /api/ops/:u/dashboard).
// Errors, alerts, scheduled jobs, AI cost per day and feature (ai_usage) and
// LINE pushes against the monthly quota. Read-only.
const ops = {
  wrap: document.getElementById('more-owner'),
  modal: document.getElementById('ops-modal'),
  body: document.getElementById('ops-body'),
  at: document.getElementById('ops-at'),
  seq: 0,
};

const usd = (n) => {
  const v = Number(n || 0);
  return `$${v.toFixed(v === 0 ? 2 : v < 0.01 ? 4 : v < 1 ? 3 : 2)}`;
};
const agoText = (iso) => {
  if (!iso) return '—';
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} d ago`;
};
const opsCard = (title, inner) => `<section class="ops-section"><h3 class="settings-subtitle">${escapeHtml(title)}</h3><div class="card card-flush ops-card">${inner}</div></section>`;
const opsRow = (label, value, meta = '', cls = '') => `<div class="row ops-row${cls ? ` ${cls}` : ''}"><span class="row-main"><span class="row-title">${escapeHtml(label)}</span>${meta ? `<span class="row-meta">${escapeHtml(meta)}</span>` : ''}</span><span class="row-end"><span class="row-value">${escapeHtml(value)}</span></span></div>`;
const unavailable = (part) => (part && part.error ? `<p class="ops-empty">Not available: ${escapeHtml(part.error.slice(0, 120))}</p>` : '');

// Horizontal bars, one per day: label, bar, value. Bars scale to the max.
function opsBars(days, key, fmt) {
  const max = Math.max(...days.map((d) => d[key]), 0) || 1;
  return `<div class="ops-bars">${days.map((d) => `<div class="ops-bar-row"><span class="ops-bar-label">${escapeHtml(new Date(`${d.day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }))}</span><span class="bar ops-bar"><span style="width:${Math.max(2, Math.round((d[key] / max) * 100))}%"></span></span><span class="ops-bar-value">${escapeHtml(fmt(d[key]))}</span></div>`).join('')}</div>`;
}

function renderOps(d) {
  const parts = [];
  const s = d.server;
  parts.push(opsCard('Server', [
    opsRow('Up for', s.uptime_s > 86400 ? `${Math.floor(s.uptime_s / 86400)} d` : `${Math.round(s.uptime_s / 3600)} h`, `Node ${s.node}`),
    opsRow('AI', s.ai === 'off' ? 'Off (kill switch)' : 'On', '', s.ai === 'off' ? 'is-warn' : ''),
    opsRow('Scheduled jobs', s.cron === 'off' ? 'Off on this server' : 'On'),
    d.users && !d.users.error ? opsRow('Users', String(d.users.total), `${d.users.active7d} logged something in the last 7 days`) : '',
  ].join('')));

  const e = d.errors;
  parts.push(opsCard('Errors', e && !e.error ? [
    opsRow('Last 24 hours', String(e.last24h), 'Error types seen', e.last24h ? 'is-warn' : ''),
    opsRow('Last 7 days', String(e.last7d)),
    ...e.top.map((x) => opsRow(x.source, `${x.count}×`, `${x.message} · ${agoText(x.last_seen)}${x.status !== 'open' ? ` · ${x.status}` : ''}`)),
  ].join('') : unavailable(e)));

  const a = d.alerts;
  parts.push(opsCard('Alerts sent to you', a && !a.error ? (a.length ? a.map((x) => opsRow(x.key, agoText(x.sent_at), `${x.severity} · ${x.summary}`, x.severity === 'critical' ? 'is-bad' : '')).join('') : '<p class="ops-empty">None</p>') : unavailable(a)));

  const j = d.jobs;
  parts.push(opsCard('Scheduled jobs', j && !j.error ? (j.length ? j.map((x) => opsRow(x.job, x.last ? (x.last.ok === false ? 'Failed' : x.last.ok ? 'OK' : 'Running') : '—', `Last ${agoText(x.last && x.last.started_at)} · ${x.runs7d} runs, ${x.failures7d} failed in 7 days`, x.failures7d ? 'is-bad' : '')).join('') : '<p class="ops-empty">No runs yet</p>') : unavailable(j)));

  const u = d.usage;
  if (u && !u.error) {
    const pct = u.pushes.quota ? Math.round((u.pushes.projected / u.pushes.quota) * 100) : 0;
    parts.push(opsCard('AI cost (estimate)', [
      opsRow('Today', usd(u.todayUsd)),
      opsRow('Last 7 days', usd(u.weekUsd)),
      opsBars(u.days, 'usd', usd),
      ...u.features.slice(0, 8).map((f) => opsRow(f.feature, usd(f.usd), `${f.calls} calls · ${f.tokens.toLocaleString('en-US')} tokens${f.failed ? ` · ${f.failed} failed` : ''}`)),
    ].join('')));
    if (u.models && u.models.length) {
      // Model routing: cost per task per model (30 days of ai_usage at most; this month and the last 7 days here).
      parts.push(opsCard('Cost per task and model', u.models.map((m) => opsRow(`${m.task} · ${m.model}`, usd(m.usd),
        `${m.calls} calls · ${usd(m.usd_per_call)} each · ${(m.avg_ms / 1000).toFixed(1)} s${m.failed ? ` · ${m.failed} failed` : ''}${m.estimated ? ' · price unknown, estimated' : ''}`, m.failed > m.calls / 4 ? 'is-warn' : '')).join('')));
    }
    parts.push(opsCard('LINE pushes', [
      opsRow('This month', String(u.pushes.month), `About ${u.pushes.projected} by month end`),
      opsRow('Quota', String(u.pushes.quota), `${pct}% projected`, pct >= 80 ? 'is-warn' : ''),
      `<span class="bar ops-quota${pct >= 100 ? ' is-over' : ''}"><span style="width:${Math.min(100, pct)}%"></span></span>`,
      opsBars(u.days, 'pushes', (n) => String(n)),
    ].join('')));
  } else {
    parts.push(opsCard('AI cost and LINE pushes', unavailable(u)));
  }
  ops.body.innerHTML = parts.join('');
}

async function openOps() {
  ops.modal.hidden = false;
  const seq = ++ops.seq;
  ops.at.textContent = 'Loading…';
  try {
    const { dashboard } = await apiRequest(`/ops/${lineUserId}/dashboard`);
    if (seq !== ops.seq) return;
    renderOps(dashboard);
    ops.at.textContent = `As of ${new Date(dashboard.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })}`;
  } catch (error) {
    if (seq !== ops.seq) return;
    ops.at.textContent = plainError(error);
  }
}

document.getElementById('more-ops').addEventListener('click', openOps);
document.getElementById('ops-refresh').addEventListener('click', openOps);
document.getElementById('ops-close').addEventListener('click', () => { ops.modal.hidden = true; });

// The Owner row shows only for OWNER_LINE_USER_ID (the API checks again).
const baseMoreLoader = TAB_LOADERS.more;
TAB_LOADERS.more = async () => {
  await baseMoreLoader();
  try {
    const { user } = await cachedGet(`/users/${lineUserId}`);
    ops.wrap.hidden = !(user && user.is_owner);
  } catch {
    ops.wrap.hidden = true;
  }
};
