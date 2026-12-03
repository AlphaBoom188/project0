const cron = require('node-cron');
const supabase = require('../config/supabase');
const { getBangkokYmd } = require('../services/bangkokDay');
const { runOnce } = require('../services/opsAgent');
const { pushMessages } = require('../services/lineMessagingClient');
const { allowUnrequested } = require('../services/pushPolicy');
const userLang = require('../services/userLanguage');
const { say } = require('../services/voice');

// Onboarding tips (MUEK_VOICE_AND_GUARDRAILS.md section 3): at most 3 in a
// user's first 7 days, at 19:00, one a day, each only while that feature is
// unused: (1) repeat payments, (2) receipt photo, (3) add Muek to a group.
// They stop for good on the first day the user logs 3+ entries. One plain
// line each (with the user's name), counted toward the 2-a-day cap. Sent tips
// live in users.tips_sent (migration 029); before it, in memory.
const TIPS = ['repeat', 'receipt', 'group'];
const sentMem = new Map();
let columnMissing = false;

async function used(lineUserId, tip) {
  if (tip === 'repeat') return ((await supabase.from('recurring_transactions').select('id', { head: true, count: 'exact' }).eq('line_user_id', lineUserId)).count || 0) > 0;
  if (tip === 'receipt') return ((await supabase.from('transactions').select('id', { head: true, count: 'exact' }).eq('line_user_id', lineUserId).not('slip_hash', 'is', null)).count || 0) > 0;
  if (tip === 'group') return ((await supabase.from('line_group_members').select('group_id', { head: true, count: 'exact' }).eq('line_user_id', lineUserId)).count || 0) > 0;
  return true;
}

async function sendOnboardingTips({ lineUserId, now = new Date() } = {}) {
  const since = new Date(now - 7 * 86400000).toISOString();
  let q = supabase.from('users').select(columnMissing ? 'line_user_id, display_name, created_at' : 'line_user_id, display_name, created_at, tips_sent').gte('created_at', since).neq('notifications_enabled', false);
  if (lineUserId) q = q.eq('line_user_id', lineUserId);
  let { data: users, error } = await q;
  if (error && /tips_sent|column/i.test(error.message)) {
    columnMissing = true;
    ({ data: users, error } = await supabase.from('users').select('line_user_id, display_name, created_at').gte('created_at', since).neq('notifications_enabled', false).match(lineUserId ? { line_user_id: lineUserId } : {}));
  }
  if (error) { console.error('job: onboarding tips failed to list users:', error.message); return { sent: 0 }; }
  let sent = 0;
  const muted = await require('../services/notifyPrefs').mutedFor('nudges', (users || []).map((u) => u.line_user_id));
  for (const u of users || []) {
    if (muted.has(u.line_user_id)) continue; // tips ride on "Gentle nudges"
    try {
      const already = new Set([...(u.tips_sent || []), ...(sentMem.get(u.line_user_id) || [])]);
      if (already.size >= 3 || already.has(`day:${getBangkokYmd(now)}`)) continue;
      // Stop once active: 3+ entries logged on one day (today counts).
      const { data: recent } = await supabase.from('transactions').select('created_at').eq('line_user_id', u.line_user_id).gte('created_at', since).limit(200);
      const perDay = new Map();
      for (const t of recent || []) { const d = getBangkokYmd(new Date(t.created_at)); perDay.set(d, (perDay.get(d) || 0) + 1); }
      if ([...perDay.values()].some((n) => n >= 3)) continue;
      let tip = null;
      for (const t of TIPS) if (!already.has(t) && !(await used(u.line_user_id, t))) { tip = t; break; }
      if (!tip) continue;
      if (!(await allowUnrequested(u.line_user_id, { now }))) continue;
      const lang = await userLang.get(u.line_user_id);
      const name = u.display_name ? u.display_name.split(/\s+/)[0] : (lang === 'en' ? 'Hi' : 'หวัดดี');
      await pushMessages(u.line_user_id, [{ type: 'text', text: say(`tip.${tip}`, lang, { name }) }]);
      const next = [...already].filter((x) => !x.startsWith('day:')).concat([tip]);
      sentMem.set(u.line_user_id, [...next, `day:${getBangkokYmd(now)}`]);
      if (!columnMissing) await supabase.from('users').update({ tips_sent: next }).eq('line_user_id', u.line_user_id);
      sent += 1;
    } catch (err) {
      console.warn(`[tips] failed (${err.message})`);
    }
  }
  return { sent };
}

function startOnboardingTipsJob() {
  cron.schedule('0 19 * * *', () => runOnce('onboardingTips', getBangkokYmd(), async () => JSON.stringify(await sendOnboardingTips())), { timezone: 'Asia/Bangkok' });
  console.log('[tips] scheduled for 19:00 Asia/Bangkok');
}

module.exports = { startOnboardingTipsJob, sendOnboardingTips };
