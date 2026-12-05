// Disk and backup housekeeping, run from the ops watchdog (services/opsAgent.js,
// every 5 minutes on the production server only). Added after the disk filled
// on 2026-12-03:
//   - checkDisk: LINE alert to the owner when free space on the volume falls
//     below DISK_ALERT_GB (default 10; under 2 GB is critical). The watchdog's
//     6-hour cooldown per key keeps it to one message per problem.
//   - cleanScratch (hourly): deletes files older than SCRATCH_KEEP_DAYS
//     (default 3): everything under backend/tests/.output (suite screenshots);
//     under Claude Code's temp folder (/private/tmp/claude-<uid>) only images
//     (.png .jpg .jpeg .webp: QA screenshots), never other files or folders,
//     since a running session may still need them (owner 2026-12-05); voice-*
//     temp folders the transcription left behind (1 day). SCRATCH_DIRS
//     (comma-separated) adds roots, images only. Never follows links.
//   - catchUpBackup: the 03:00 backup is skipped when the Mac sleeps (lid
//     closed on battery). When the newest complete backup is over 26 hours
//     old, run today's slot now (runOnce keeps it to once a day).
const fs = require('fs');
const os = require('os');
const path = require('path');

const GB = 1024 ** 3;
const alertGb = () => Number(process.env.DISK_ALERT_GB) || 10;
const keepDays = () => Number(process.env.SCRATCH_KEEP_DAYS) || 3;

async function diskFree(target = '/') {
  const s = await fs.promises.statfs(target);
  return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
}

async function checkDisk({ alert, now = new Date(), target = '/', free = null } = {}) {
  const d = free === null ? await diskFree(target) : { free, total: 0 };
  const gb = d.free / GB;
  if (gb >= alertGb()) return { ok: true, freeGb: Math.round(gb * 10) / 10 };
  const critical = gb < 2;
  const r = await alert({
    key: 'disk_low',
    severity: critical ? 'critical' : 'high',
    title: critical ? 'Disk almost full' : 'Disk space low',
    summary: `Only ${gb.toFixed(1)} GB free on this Mac (alert below ${alertGb()} GB). ${critical ? 'Logs, backups and voice messages can start failing. ' : ''}Old QA screenshots are cleared automatically; check ~/Library/Application Support, ~/Library/Developer and ~/Downloads for large files.`,
    details: { free_gb: Math.round(gb * 10) / 10 },
  }, { now });
  return { ok: false, freeGb: Math.round(gb * 10) / 10, alerted: Boolean(r && r.delivered) };
}

const IMAGES = /\.(png|jpe?g|webp)$/i;

function scratchRoots() {
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  const roots = [
    { dir: path.join(__dirname, '..', 'tests', '.output'), days: keepDays() },
    ...(uid !== null ? [{ dir: `/private/tmp/claude-${uid}`, days: keepDays(), only: IMAGES, keepDirs: true }] : []),
    ...String(process.env.SCRATCH_DIRS || '').split(',').map((d) => d.trim()).filter(Boolean).map((dir) => ({ dir, days: keepDays(), only: IMAGES, keepDirs: true })),
  ];
  return roots;
}

// Deletes old regular files under `dir`, then empty folders. -> { files, bytes }.
// opts.only: a filename pattern (others are left alone); opts.keepDirs: never remove folders.
function sweep(dir, cutoffMs, out = { files: 0, bytes: 0 }, depth = 0, opts = {}) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) {
      const before = out.files;
      if (depth < 12) sweep(p, cutoffMs, out, depth + 1, opts);
      if (opts.keepDirs) continue;
      // Empty now: remove it if this sweep emptied it or it's old (a fresh empty folder may be in use).
      try { if (!fs.readdirSync(p).length && (out.files > before || fs.statSync(p).mtimeMs < cutoffMs)) { fs.rmdirSync(p); out.files += 1; } } catch { /* in use */ }
    } else if (e.isFile()) {
      if (opts.only && !opts.only.test(e.name)) continue;
      try {
        const st = fs.statSync(p);
        if (st.mtimeMs < cutoffMs) { fs.unlinkSync(p); out.files += 1; out.bytes += st.size; }
      } catch { /* gone or not ours */ }
    }
  }
  return out;
}

let lastSweep = 0;
function cleanScratch({ now = Date.now(), force = false, roots = scratchRoots() } = {}) {
  if (!force && now - lastSweep < 3600000) return null;
  lastSweep = now;
  const total = { files: 0, bytes: 0 };
  for (const { dir, days, only, keepDirs } of roots) {
    if (!fs.existsSync(dir)) continue;
    const r = sweep(dir, now - days * 86400000, undefined, 0, { only, keepDirs });
    total.files += r.files; total.bytes += r.bytes;
  }
  // Voice temp folders (voiceTranscription toWav) that a crash left behind: 1 day.
  try {
    for (const name of fs.readdirSync(os.tmpdir())) {
      if (!name.startsWith('voice-')) continue;
      const p = path.join(os.tmpdir(), name);
      if (fs.statSync(p).mtimeMs < now - 86400000) { fs.rmSync(p, { recursive: true, force: true }); total.files += 1; }
    }
  } catch { /* tmp unreadable */ }
  if (total.files) console.log(`[housekeeping] removed ${total.files} old scratch files (${Math.round(total.bytes / 1048576)} MB)`);
  return total;
}

// Newest complete backup folder's age in hours (null when none).
function newestBackupAgeHours(root, now = Date.now()) {
  try {
    const dirs = fs.readdirSync(root).filter((n) => !n.endsWith('.partial')).map((n) => fs.statSync(path.join(root, n))).filter((s) => s.isDirectory());
    if (!dirs.length) return null;
    return (now - Math.max(...dirs.map((s) => s.mtimeMs))) / 3600000;
  } catch { return null; }
}

async function catchUpBackup({ now = new Date(), run } = {}) {
  if (process.env.BACKUP === 'off') return null;
  const { backupRoot } = require('./backup');
  const age = newestBackupAgeHours(backupRoot(), now.getTime());
  if (age !== null && age < 26) return { ok: true, ageHours: Math.round(age) };
  console.log(`[backup] newest backup is ${age === null ? 'missing' : `${Math.round(age)} h old`}: catching up`);
  return run();
}

module.exports = { IMAGES, diskFree, checkDisk, cleanScratch, sweep, scratchRoots, newestBackupAgeHours, catchUpBackup };
