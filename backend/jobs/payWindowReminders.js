const { getBangkokYmd } = require('../services/bangkokDay');
const { runOnce } = require('../services/opsAgent');
const cron = require('node-cron');
const supabase = require('../config/supabase');
const { pushMessages } = require('../services/lineMessagingClient');
const { billDueCard } = require('../services/chatCards');
const { getUserPreferences } = require('../services/userPreferences');
const { remindersDueToday } = require('../services/payWindow');

const fmt = (ymdStr) => new Date(`${ymdStr}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function reminderText(rule, reminder) {
  const what = `"${rule.description || 'Recurring payment'}" (${parseFloat(rule.amount).toFixed(2)})`;
  return reminder.kind === 'due'
    ? `Reminder: ${what} is due between ${fmt(reminder.start)} and ${fmt(reminder.end)}. Mark it paid in the app once it's done.`
    : `Overdue: ${what} was due by ${fmt(reminder.end)} and isn't marked paid yet.`;
}

// Pay-window reminders for monthly recurring rules (see services/payWindow.js).
// Auto-logging itself is untouched -- jobs/recurringTransactions.js still logs
// on next_run_date; this only nudges about paying. `lineUserId` scopes a run to
// one user (tests); `now` lets tests pick the day. The cron passes neither.
async function sendPayWindowReminders({ lineUserId, now = new Date() } = {}) {
  let query = supabase
    .from('recurring_transactions')
    .select('*')
    .eq('is_active', true)
    .eq('frequency', 'monthly')
    .or('pay_start_day.not.is.null,pay_end_day.not.is.null');
  if (lineUserId) query = query.eq('line_user_id', lineUserId);

  const { data: rules, error } = await query;
  if (error) {
    console.error('[pay-window] failed to list rules:', error.message);
    return;
  }

  // Bills with an open alert reminder get their "due" push from the reminder job; the overdue push stays here.
  let withAlert = new Set();
  try {
    const store = require('../services/reminderStore');
    if ((rules || []).length && (await store.hasTasksV2())) {
      const { data: linked } = await supabase.from('reminders').select('recurring_id, line_user_id').eq('kind', 'bill').eq('status', 'open').in('recurring_id', rules.map((r) => r.id)).in('line_user_id', [...new Set(rules.map((r) => r.line_user_id))]);
      const owner = new Map(rules.map((r) => [r.id, r.line_user_id]));
      withAlert = new Set((linked || []).filter((x) => owner.get(x.recurring_id) === x.line_user_id).map((x) => x.recurring_id));
    }
  } catch (err) {
    console.error('[pay-window] could not list bill reminders:', err.message);
  }

  for (const rule of rules || []) {
    try {
      let reminders = remindersDueToday(rule, now);
      if (withAlert.has(rule.id)) reminders = reminders.filter((r) => r.kind !== 'due');
      if (reminders.length === 0) continue;
      const { notificationsEnabled } = await getUserPreferences(rule.line_user_id);
      if (!notificationsEnabled) continue;
      if (!(await require('../services/notifyPrefs').wants(rule.line_user_id, 'bills'))) continue;
      // One bill-due card per push (Mark paid · Remind tomorrow); the most
      // pressing one when there are two. A bill the user set up: not capped.
      const reminder = reminders.find((r) => r.kind !== 'due') || reminders[0];
      const lang = await require('../services/userLanguage').get(rule.line_user_id);
      const daysOverdue = reminder.kind === 'due' ? 0 : Math.max(1, Math.round((new Date(`${getBangkokYmd(now)}T00:00:00Z`) - new Date(`${reminder.end}T00:00:00Z`)) / 86400000));
      await pushMessages(rule.line_user_id, [billDueCard({ lang, rule, kind: reminder.kind === 'due' ? 'due' : 'overdue', windowLabel: require('../services/chatCards').shortRange(reminder.start, reminder.end, lang), daysOverdue })]);
    } catch (err) {
      console.error('[pay-window] failed for rule', rule.id, err.message);
    }
  }
}

function startPayWindowReminderJob() {
  cron.schedule(
    '0 9 * * *',
    () => {
      console.log('[pay-window] running...');
      runOnce('payWindowReminders', getBangkokYmd(), () => sendPayWindowReminders()).then(() => console.log('[pay-window] done'));
    },
    { timezone: 'Asia/Bangkok' }
  );
  console.log('[pay-window] scheduled for 09:00 Asia/Bangkok');
}

module.exports = { startPayWindowReminderJob, sendPayWindowReminders };
