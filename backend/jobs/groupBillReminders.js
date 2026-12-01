const cron = require('node-cron');
const { getBangkokYmd } = require('../services/bangkokDay');
const { runOnce } = require('../services/opsAgent');
const supabase = require('../config/supabase');
const { digestMessages, pushToGroup } = require('../services/groupBillNotify');

const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const MIN_AGE_MS = 20 * 60 * 60 * 1000; // a bill posted this afternoon isn't nagged about tonight

// 19:00 Bangkok: "Don't forget to pay" in every active group that has an open
// bill at least 20 hours old with someone still unpaid, or a bill due
// tomorrow, today or earlier (migration 031; "Due tomorrow" the evening
// before, however new the bill is). One push per group (each push counts
// once per group member against the LINE message quota).
// GROUP_REMINDERS=off disables it. `groupId` scopes a run to one group (tests);
// the cron passes nothing.
async function sendGroupBillReminders({ groupId, now = new Date() } = {}) {
  const cutoff = new Date(now.getTime() - MIN_AGE_MS).toISOString();
  const openBills = () => {
    let q = supabase.from('group_expenses').select('group_id, line_groups!inner ( is_active )')
      .eq('kind', 'expense').eq('status', 'open').eq('line_groups.is_active', true);
    if (groupId) q = q.eq('group_id', groupId);
    return q;
  };
  const [old, due] = await Promise.all([
    openBills().lte('created_at', cutoff),
    openBills().lte('due_date', addDays(getBangkokYmd(now), 1)),
  ]);
  if (old.error) {
    console.error('job: group bill reminders failed to list bills:', old.error.message);
    return { groups: 0 };
  }
  // Before migration 031 there is no due_date: the old-bill list is enough.
  const data = [...old.data, ...(due.error ? [] : due.data)];
  let sent = 0;
  for (const id of [...new Set(data.map((r) => r.group_id))]) {
    try {
      const messages = await digestMessages(id, { now });
      if (messages && (await pushToGroup(id, messages))) sent += 1;
    } catch (err) {
      console.error(`[group-reminders] failed for a group: ${err.message}`);
    }
  }
  return { groups: sent };
}

function startGroupBillReminderJob() {
  if (process.env.GROUP_REMINDERS === 'off') {
    console.log('[group-reminders] off (GROUP_REMINDERS=off)');
    return;
  }
  cron.schedule(
    '0 19 * * *',
    () => {
      console.log('[group-reminders] running...');
      runOnce('groupBillReminders', getBangkokYmd(), () => sendGroupBillReminders()).then(() => console.log('[group-reminders] done'));
    },
    { timezone: 'Asia/Bangkok' }
  );
  console.log('[group-reminders] scheduled for 19:00 Asia/Bangkok');
}

module.exports = { startGroupBillReminderJob, sendGroupBillReminders };
