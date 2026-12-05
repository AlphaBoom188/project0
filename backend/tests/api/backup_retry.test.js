// jobs/nightlyBackup.js backupNow: a backup attempt that failed or got stuck
// (the Mac slept mid-run on 2026-12-05) no longer holds the day's only slot:
// it retries in day#2, day#3 (at most 3 a day), waits while an attempt is
// still running (under an hour), and stops once one succeeded. Uses its own
// job name in job_runs (cleaned up); nothing is backed up.
const { BACKEND } = require('../lib');
const { createClient } = require('@supabase/supabase-js');
const { backupNow } = require(`${BACKEND}/jobs/nightlyBackup.js`);
const { getBangkokYmd } = require(`${BACKEND}/services/bangkokDay.js`);

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const JOB = `test_backup_${Date.now().toString(36)}`;
const day = getBangkokYmd();
const ok = async () => ({ dir: '/tmp/x', tables: { users: 3 }, files: 1 });
const boom = async () => { throw new Error('fetch failed'); };
const slots = async () => ((await db.from('job_runs').select('slot, ok').eq('job', JOB).order('started_at')).data || []);

(async () => {
  try {
    let r = await backupNow({ job: JOB, run: boom });
    assert(r.ok === false && (await slots()).map((x) => x.slot).join() === day, 'first attempt fails in the day slot');
    r = await backupNow({ job: JOB, run: boom });
    assert(r.ok === false && (await slots()).map((x) => x.slot).join() === `${day},${day}#2`, 'a failed attempt is retried in day#2 (not skipped)');
    r = await backupNow({ job: JOB, run: ok });
    let s = await slots();
    assert(r.ok === true && s.length === 3 && s[2].slot === `${day}#3` && s[2].ok === true, 'the third attempt succeeds in day#3');
    r = await backupNow({ job: JOB, run: ok });
    assert(r.skipped && r.done && (await slots()).length === 3, 'once one succeeded, nothing more runs today');

    await db.from('job_runs').delete().eq('job', JOB);
    await db.from('job_runs').insert({ job: JOB, slot: day }); // started, no result yet
    r = await backupNow({ job: JOB, run: ok });
    assert(r.skipped && r.running && (await slots()).length === 1, 'an attempt still running (under an hour) is left alone');
    r = await backupNow({ job: JOB, run: ok, now: Date.now() + 61 * 60000 });
    s = await slots();
    assert(r.ok === true && s.length === 2 && s[1].slot === `${day}#2`, 'a stuck attempt (an hour with no result) gets another slot');

    await db.from('job_runs').delete().eq('job', JOB);
    for (const n of [1, 2, 3]) await backupNow({ job: JOB, run: boom });
    r = await backupNow({ job: JOB, run: ok });
    assert(r.skipped && r.gaveUp && (await slots()).length === 3, 'at most 3 attempts a day');
  } catch (e) {
    assert(false, `crashed: ${e.message}`);
  } finally {
    await db.from('job_runs').delete().eq('job', JOB);
  }
  process.exit(failures ? 1 : 0);
})();
