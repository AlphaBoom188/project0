// services/housekeeping.js (added after the disk filled on 2026-12-03): the
// low-disk alert, the 3-day scratch sweep and the missed-backup catch-up.
// Temp folders only; nothing real is deleted.
const { BACKEND } = require('../lib');
const fs = require('fs');
const os = require('os');
const path = require('path');
const hk = require(`${BACKEND}/services/housekeeping.js`);

let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const GB = 1024 ** 3;
const DAY = 86400000;

(async () => {
  // --- Disk ---
  const alerts = [];
  const alert = async (a) => { alerts.push(a); return { delivered: true }; };
  let r = await hk.checkDisk({ alert, free: 50 * GB });
  assert(r.ok && alerts.length === 0, '50 GB free: no alert');
  r = await hk.checkDisk({ alert, free: 7 * GB });
  assert(!r.ok && alerts[0].key === 'disk_low' && alerts[0].severity === 'high' && /7\.0 GB free/.test(alerts[0].summary), `under 10 GB: a high alert with the free space (got ${JSON.stringify(alerts[0])})`);
  r = await hk.checkDisk({ alert, free: 0.9 * GB });
  assert(alerts[1].severity === 'critical' && alerts[1].title === 'Disk almost full', 'under 2 GB: critical');
  process.env.DISK_ALERT_GB = '20';
  r = await hk.checkDisk({ alert, free: 15 * GB });
  assert(!r.ok, 'DISK_ALERT_GB raises the threshold');
  delete process.env.DISK_ALERT_GB;
  const real = await hk.diskFree('/');
  assert(real.free > 0 && real.total > real.free, 'reads the real volume');

  // --- Scratch sweep ---
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-test-'));
  const now = Date.now();
  const make = (rel, ageDays) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'.repeat(100)); const t = new Date(now - ageDays * DAY); fs.utimesSync(p, t, t); return p; };
  const oldShot = make('shots/old.png', 5);
  const newShot = make('shots/new.png', 1);
  const oldDeep = make('a/b/c/old.txt', 4);
  fs.symlinkSync(oldShot, path.join(root, 'link.png'));
  const t = new Date(now - 5 * DAY);
  fs.utimesSync(path.join(root, 'a/b/c'), t, t); fs.utimesSync(path.join(root, 'a/b'), t, t); fs.utimesSync(path.join(root, 'a'), t, t);
  const out = hk.cleanScratch({ now, force: true, roots: [{ dir: root, days: 3 }] });
  assert(!fs.existsSync(oldShot) && !fs.existsSync(oldDeep) && fs.existsSync(newShot), 'files older than 3 days go, newer ones stay');
  assert(out.files >= 2 && !fs.existsSync(path.join(root, 'a')), `empty old folders go too (removed ${out.files})`);
  assert(fs.lstatSync(path.join(root, 'link.png')).isSymbolicLink(), 'links are never followed or removed');
  assert(hk.cleanScratch({ now: now + 60000, roots: [{ dir: root, days: 3 }] }) === null, 'runs at most once an hour');
  assert(hk.scratchRoots().some((x) => x.dir.endsWith(path.join('tests', '.output'))), 'suite screenshots are a root');
  // Claude Code's temp folder: only old images go; other files and every folder stay (a session may need them).
  const croot = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-claude-'));
  const cm = (rel, ageDays) => { const p = path.join(croot, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'); const tt = new Date(now - ageDays * DAY); fs.utimesSync(p, tt, tt); return p; };
  const oldPng = cm('s1/scratchpad/shots/a.png', 5);
  const oldJpeg = cm('s1/scratchpad/report/img/b.JPEG', 5);
  const oldWebp = cm('s1/c.webp', 4);
  const newPng = cm('s1/d.png', 1);
  const oldJs = cm('s1/scratchpad/shots.js', 9);
  const oldOut = cm('s1/tasks/x.output', 9);
  const oldJson = cm('s1/scratchpad/report/files.json', 9);
  const emptyOld = path.join(croot, 's1/empty'); fs.mkdirSync(emptyOld); const eo = new Date(now - 9 * DAY); fs.utimesSync(emptyOld, eo, eo);
  const claudeRoot = hk.scratchRoots().find((x) => x.dir.startsWith('/private/tmp/claude-'));
  assert(!claudeRoot || (claudeRoot.only && claudeRoot.keepDirs), 'the Claude temp root is images-only and keeps folders');
  hk.cleanScratch({ now, force: true, roots: [{ dir: croot, days: 3, only: hk.IMAGES, keepDirs: true }] });
  assert(![oldPng, oldJpeg, oldWebp].some((f) => fs.existsSync(f)) && fs.existsSync(newPng), 'old .png/.jpeg/.webp go, a new image stays');
  assert([oldJs, oldOut, oldJson].every((f) => fs.existsSync(f)) && fs.existsSync(emptyOld) && fs.existsSync(path.join(croot, 's1/scratchpad/shots')), 'old non-image files and folders (even empty ones) stay');
  fs.rmSync(croot, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });

  // --- Backup catch-up ---
  const broot = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-backup-'));
  process.env.BACKUP_DIR = broot;
  let ran = 0;
  const run = async () => { ran += 1; return { ran: true }; };
  r = await hk.catchUpBackup({ run });
  assert(ran === 1, 'no backup at all: runs one');
  const d = path.join(broot, '2026-12-01T20-00-00');
  fs.mkdirSync(d);
  const old = new Date(now - 30 * 3600000); fs.utimesSync(d, old, old);
  r = await hk.catchUpBackup({ run });
  assert(ran === 2, 'newest backup 30 h old (slept through 03:00): runs one');
  fs.mkdirSync(path.join(broot, '2026-12-02T20-00-00'));
  r = await hk.catchUpBackup({ run });
  assert(ran === 2 && r.ok, 'a backup from the last 26 h: nothing to do');
  fs.mkdirSync(path.join(broot, '2026-12-03T20-00-00.partial'));
  fs.utimesSync(path.join(broot, '2026-12-02T20-00-00'), old, old);
  r = await hk.catchUpBackup({ run });
  assert(ran === 3, 'a partial folder does not count as a backup');
  process.env.BACKUP = 'off';
  assert((await hk.catchUpBackup({ run })) === null && ran === 3, 'BACKUP=off: no catch-up');
  delete process.env.BACKUP; delete process.env.BACKUP_DIR;
  fs.rmSync(broot, { recursive: true, force: true });
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); console.log('FAIL: crashed'); process.exit(1); });
