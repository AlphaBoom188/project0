const cron = require('node-cron');
const { getBangkokYmd } = require('../services/bangkokDay');
const { runOnce } = require('../services/opsAgent');
const { runBackup } = require('../services/backup');

// 03:00 Bangkok: back up the database and storage to this machine
// (services/backup.js). BACKUP=off disables it. A failure is logged as a
// critical job error, so the ops agent alerts the owner.
// Today's backup, at most once successfully a day. A run that died part-way
// (the Mac slept mid-download, the network dropped) used to hold the day's
// only slot, so the catch-up never retried; now a failed or stuck attempt
// (no result after an hour) gets another slot (day#2, day#3), up to 3 a day.
// `job` and `run` are for tests.
const MAX_ATTEMPTS = 3;
const STUCK_MS = 60 * 60 * 1000;
async function backupNow({ job = 'nightlyBackup', run = runBackup, now = Date.now() } = {}) {
  const day = getBangkokYmd(new Date(now));
  const supabase = require('../config/supabase');
  const { data, error } = await supabase.from('job_runs').select('slot, ok, started_at').eq('job', job).like('slot', `${day}%`);
  const rows = error ? [] : data || [];
  if (rows.some((r) => r.ok === true)) return { skipped: true, done: true };
  if (rows.some((r) => r.ok === null && now - new Date(r.started_at).getTime() < STUCK_MS)) return { skipped: true, running: true };
  if (rows.length >= MAX_ATTEMPTS) return { skipped: true, gaveUp: true };
  const slot = rows.length ? `${day}#${rows.length + 1}` : day;
  return runOnce(job, slot, async () => {
    try {
      const r = await run();
      const total = Object.values(r.tables).reduce((s, n) => s + n, 0);
      console.log(`[backup] ${r.dir}: ${total} rows, ${r.files} files`);
      return `${total} rows, ${r.files} files`;
    } catch (error) {
      console.error(`job: nightly backup failed: ${error.message}`);
      throw error;
    }
  });
}

function startNightlyBackupJob() {
  if (process.env.BACKUP === 'off') {
    console.log('[backup] off (BACKUP=off)');
    return;
  }
  cron.schedule('0 3 * * *', () => backupNow(), { timezone: 'Asia/Bangkok' });
  console.log('[backup] nightly backup scheduled for 03:00 Asia/Bangkok');
}

module.exports = { startNightlyBackupJob, backupNow };
