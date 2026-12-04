const cron = require('node-cron');
const { getBangkokYmd } = require('../services/bangkokDay');
const { runOnce } = require('../services/opsAgent');
const { runBackup } = require('../services/backup');

// 03:00 Bangkok: back up the database and storage to this machine
// (services/backup.js). BACKUP=off disables it. A failure is logged as a
// critical job error, so the ops agent alerts the owner.
// One run for today's Bangkok slot (runOnce: at most once a day). Also used by
// the watchdog's catch-up when the Mac slept through 03:00 (housekeeping.js).
function backupNow() {
  return runOnce('nightlyBackup', getBangkokYmd(), async () => {
    try {
      const r = await runBackup();
      const rows = Object.values(r.tables).reduce((s, n) => s + n, 0);
      console.log(`[backup] ${r.dir}: ${rows} rows, ${r.files} files`);
      return `${rows} rows, ${r.files} files`;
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
