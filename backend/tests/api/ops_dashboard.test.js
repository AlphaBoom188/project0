// Ops dashboard: pure summaries (AI cost per day and feature, pushes against
// the quota, jobs) and the API's owner-only rule; loadDashboard degrades per
// part instead of failing.
const { BASE, BACKEND } = require('../lib');
const { summarizeUsage, summarizeJobs, loadDashboard, isOwner } = require(`${BACKEND}/services/opsDashboard.js`);

let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };

(async () => {
  const now = new Date('2026-12-10T05:00:00Z'); // 12:00 Bangkok, 10 Dec
  const at = (d, h = 3) => new Date(`2026-12-${String(d).padStart(2, '0')}T0${h}:00:00Z`).toISOString();
  const rows = [
    { feature: 'receipt:low', model: 'gpt-4o-mini', prompt_tokens: 1000000, completion_tokens: 0, ok: true, created_at: at(10) },
    { feature: 'receipt:high', model: 'gpt-4o-mini', prompt_tokens: 0, completion_tokens: 1000000, ok: false, created_at: at(9) },
    { feature: 'forward', model: 'gpt-4o-mini', prompt_tokens: 2000, completion_tokens: 100, ok: true, created_at: at(4) },
    { feature: 'text_parse', model: 'gpt-4o-mini', prompt_tokens: 500, completion_tokens: 50, ok: true, created_at: at(1) }, // outside the 7 days
    { feature: 'push', completion_tokens: 3, created_at: at(10) },
    { feature: 'push', completion_tokens: 2, created_at: at(2) },
  ];
  const u = summarizeUsage(rows, { now, quota: 300 });
  assert(u.days.length === 7 && u.days[6].day === '2026-12-10' && u.days[0].day === '2026-12-04', 'seven Bangkok days ending today');
  assert(u.todayUsd === 0.15 && u.days[5].usd === 0.6, `cost per day from list prices (today ${u.todayUsd}, yesterday ${u.days[5].usd})`);
  const receipt = u.features.find((f) => f.feature === 'receipt');
  assert(receipt && receipt.calls === 2 && receipt.failed === 1 && u.features[0].feature === 'receipt', 'features merge low/high detail, count failures, most expensive first');
  assert(!u.features.some((f) => f.feature === 'text_parse'), 'rows older than 7 days are left out of the features');
  assert(u.pushes.month === 5 && u.pushes.projected === Math.round((5 / ((now - new Date('2026-12-01T00:00:00+07:00')) / 86400000)) * 31) && u.pushes.quota === 300, `pushes this month and the month-end projection (got ${JSON.stringify(u.pushes)})`);
  assert(u.days[6].pushes === 3, 'pushes per day');

  const jobs = summarizeJobs([
    { job: 'dailyDigest', slot: '2026-12-10', started_at: at(10), ok: true },
    { job: 'dailyDigest', slot: '2026-12-09', started_at: at(9), ok: false },
    { job: 'aiUsage', slot: '2026-12-10', started_at: at(10), ok: true },
  ], now);
  assert(jobs[0].job === 'dailyDigest' && jobs[0].failures7d === 1 && jobs[0].last.ok === true && jobs[0].runs7d === 2, 'jobs: last run, runs and failures in 7 days, failing ones first');

  const d = await loadDashboard();
  assert(d.server && typeof d.server.uptime_s === 'number' && ['on', 'off'].includes(d.server.ai), 'loadDashboard returns server info');
  assert(['errors', 'alerts', 'jobs', 'usage', 'users'].every((k) => k in d), 'every part is present (data or { error })');
  assert(!JSON.stringify(d).includes('stack'), 'no stacks in the dashboard');

  const prev = process.env.OWNER_LINE_USER_ID;
  process.env.OWNER_LINE_USER_ID = 'Uowner';
  assert(isOwner('Uowner') && !isOwner('test_x') && !isOwner(''), 'isOwner matches OWNER_LINE_USER_ID only');
  delete process.env.OWNER_LINE_USER_ID;
  assert(!isOwner('Uowner') && !isOwner(undefined), 'no owner set: nobody');
  if (prev) process.env.OWNER_LINE_USER_ID = prev;

  const res = await fetch(`${BASE}/api/ops/test_ops_nobody/dashboard`);
  assert(res.status === 403, `a non-owner gets 403 (got ${res.status})`);
  const user = 'test_ops_user';
  await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ line_user_id: user, display_name: 'Ops' }) });
  const me = await (await fetch(`${BASE}/api/users/${user}`)).json();
  assert(me.user && me.user.is_owner === false, 'GET /users says is_owner: false for others');
  await require(`${BACKEND}/services/accountErase.js`).eraseAccount(user).catch(() => {});
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
