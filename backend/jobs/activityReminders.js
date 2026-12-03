const { getBangkokYmd, getBangkokDayRangeISO } = require('../services/bangkokDay');
const { runOnce } = require('../services/opsAgent');
const cron = require('node-cron');
const supabase = require('../config/supabase');
const { pushMessages } = require('../services/lineMessagingClient');
const { nudgeCard } = require('../services/chatCards');
const { allowUnrequested, nudgeAnswered } = require('../services/pushPolicy');
const userLang = require('../services/userLanguage');

// The nudge (MUEK_VOICE_AND_GUARDRAILS.md section 3): 20:00 only (the 12:00 run
// is gone), only when nothing is logged today, as a one-tap card: the user's 2
// most frequent entries as quick replies plus "Nothing today". It counts
// toward the 2 unrequested pushes a day, stops after 3 ignored in a row and
// comes back once the user logs something (services/pushPolicy.js).
// `lineUserId` scopes a run to one user (tests); the cron passes nothing.

// The 2 entries the user logs most (same description and amount), last 60 days.
async function frequentEntries(lineUserId) {
  const since = new Date(Date.now() - 60 * 86400000).toISOString();
  const { data } = await supabase.from('transactions').select('description, amount').eq('line_user_id', lineUserId).eq('type', 'expense')
    .gte('transaction_date', since).not('description', 'is', null).limit(500);
  const counts = new Map();
  for (const t of data || []) {
    const d = String(t.description).trim();
    if (!d || d.length > 16) continue;
    const key = `${d.toLowerCase()}|${Number(t.amount)}`;
    const c = counts.get(key) || { description: d, amount: Number(t.amount), n: 0 };
    c.n += 1;
    counts.set(key, c);
  }
  return [...counts.values()].filter((c) => c.n >= 2).sort((a, b) => b.n - a.n).slice(0, 2);
}

async function sendActivityReminder({ lineUserId, now = new Date() } = {}) {
  let usersQuery = supabase.from('users').select('line_user_id').eq('notifications_enabled', true);
  if (lineUserId) usersQuery = usersQuery.eq('line_user_id', lineUserId);
  const { data: users, error } = await usersQuery;
  if (error) {
    console.error('[activity-reminder] failed to list users:', error.message);
    return;
  }
  const { startISO: todayStartISO } = getBangkokDayRangeISO(now);
  const sinceYesterdayNudge = new Date(new Date(todayStartISO).getTime() - 4 * 3600000).toISOString(); // 20:00 yesterday
  const langs = await userLang.getMany((users || []).map((u) => u.line_user_id));

  const muted = await require('../services/notifyPrefs').mutedFor('nudges', (users || []).map((u) => u.line_user_id));
  for (const user of users || []) {
    if (muted.has(user.line_user_id)) continue;
    try {
      const { data: recent, error: txError } = await supabase.from('transactions').select('transaction_date, created_at')
        .eq('line_user_id', user.line_user_id).gte('created_at', sinceYesterdayNudge).limit(50);
      if (txError) throw txError;
      if ((recent || []).length) await nudgeAnswered(user.line_user_id); // logged since the last nudge
      if ((recent || []).some((t) => t.transaction_date >= todayStartISO)) continue; // something logged today
      if (!(await allowUnrequested(user.line_user_id, { now, kind: 'nudge' }))) continue;
      await pushMessages(user.line_user_id, [nudgeCard({ lang: langs.get(user.line_user_id), frequent: await frequentEntries(user.line_user_id) })]);
    } catch (err) {
      console.error('[activity-reminder] failed for user', user.line_user_id, err.message);
    }
  }
}

function startActivityReminderJob() {
  cron.schedule(
    '0 20 * * *',
    () => {
      console.log('[activity-reminder] running (evening)...');
      runOnce('activityReminder', `${getBangkokYmd()}-evening`, () => sendActivityReminder()).then(() => console.log('[activity-reminder] done (evening)'));
    },
    { timezone: 'Asia/Bangkok' }
  );
  console.log('[activity-reminder] scheduled for 20:00 Asia/Bangkok');
}

module.exports = { startActivityReminderJob, sendActivityReminder, frequentEntries };
