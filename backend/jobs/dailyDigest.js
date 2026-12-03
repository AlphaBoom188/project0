const { getBangkokYmd, getBangkokDayRangeISO, bangkokParts, bangkokMidnight } = require('../services/bangkokDay');
const { runOnce } = require('../services/opsAgent');
const cron = require('node-cron');
const supabase = require('../config/supabase');
const { pushMessages } = require('../services/lineMessagingClient');
const { digestCard } = require('../services/chatCards');
const { allowUnrequested } = require('../services/pushPolicy');
const userLang = require('../services/userLanguage');

// Day summary at 21:00 Bangkok (board LineGroup "1:1 messages"): one card,
// "You spent ฿540", up to 3 category rows, "฿x left to spend this cycle",
// quick reply Open history. Only on days with spending, only with
// notifications on, and it counts toward the 2 unrequested pushes a day.
// "Today" is the Bangkok calendar day. `lineUserId` scopes a run (tests).
async function sendDailyDigest({ lineUserId, now = new Date() } = {}) {
  let usersQuery = supabase.from('users').select('line_user_id, display_name, billing_cycle_start_day').eq('notifications_enabled', true);
  if (lineUserId) usersQuery = usersQuery.eq('line_user_id', lineUserId);
  const { data: users, error } = await usersQuery;
  if (error) {
    console.error('[daily-digest] failed to list users:', error.message);
    return;
  }
  const { startISO, endISO } = getBangkokDayRangeISO(now);
  const langs = await userLang.getMany((users || []).map((u) => u.line_user_id));

  const muted = await require('../services/notifyPrefs').mutedFor('digest', (users || []).map((u) => u.line_user_id));
  for (const user of users || []) {
    if (muted.has(user.line_user_id)) continue;
    try {
      const { data: today, error: txError } = await supabase.from('transactions').select('amount, type, categories(name)')
        .eq('line_user_id', user.line_user_id).eq('type', 'expense').gte('transaction_date', startISO).lt('transaction_date', endISO);
      if (txError) throw txError;
      if (!today || today.length === 0) continue; // skip empty days
      if (!(await allowUnrequested(user.line_user_id, { now }))) continue;

      const byCat = new Map();
      for (const t of today) {
        const name = t.categories?.name || 'Others';
        byCat.set(name, (byCat.get(name) || 0) + Number(t.amount));
      }
      const categories = [...byCat].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
      const spent = categories.reduce((s, c) => s + c.amount, 0);

      // Left to spend this cycle: monthly budgets minus this cycle's spending.
      let leftThisCycle = null;
      const { data: cats } = await supabase.from('categories').select('budget_amount, budget_period').eq('line_user_id', user.line_user_id).eq('type', 'expense');
      const budget = (cats || []).filter((c) => c.budget_period === 'monthly' && c.budget_amount).reduce((s, c) => s + Number(c.budget_amount), 0);
      if (budget > 0) {
        const day = user.billing_cycle_start_day || 1;
        const { year } = bangkokParts(now);
        let { month } = bangkokParts(now);
        if (bangkokMidnight(year, month, day) > now) month -= 1;
        const { data: cycle } = await supabase.from('transactions').select('amount').eq('line_user_id', user.line_user_id).eq('type', 'expense')
          .gte('transaction_date', bangkokMidnight(year, month, day).toISOString()).lt('transaction_date', bangkokMidnight(year, month + 1, day).toISOString());
        leftThisCycle = budget - (cycle || []).reduce((s, t) => s + Number(t.amount), 0);
      }
      const name = user.display_name ? user.display_name.split(/\s+/)[0] : null;
      await pushMessages(user.line_user_id, [digestCard({ lang: langs.get(user.line_user_id), name, spent, categories, leftThisCycle })]);
    } catch (err) {
      console.error('[daily-digest] failed for user', user.line_user_id, err.message);
    }
  }
}

function startDailyDigestJob() {
  cron.schedule(
    '0 21 * * *',
    () => {
      console.log('[daily-digest] running...');
      runOnce('dailyDigest', getBangkokYmd(), () => sendDailyDigest()).then(() => console.log('[daily-digest] done'));
    },
    { timezone: 'Asia/Bangkok' }
  );
  console.log('[daily-digest] scheduled for 21:00 Asia/Bangkok');
}

module.exports = { startDailyDigestJob, sendDailyDigest };
