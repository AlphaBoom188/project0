#!/usr/bin/env node
// Ship a release. Production serves pinned copies of liff-app/ (LIFF_DIR) and,
// since 2026-12-05, of backend/ too (the launchd agent runs
// <dir>/current-backend/index.js), so edits and branch switches in the working
// tree never reach prod until they are released:
//
//   npm run release              export the COMMITTED liff-app/ at HEAD
//   npm run release -- <ref>     ...at another commit/branch/tag
//   npm run release -- status    what is live, and whether HEAD differs
//   npm run release -- rollback  point back at the previous release
//
// Layout: <dir>/releases/<yyyymmddhhmmss>-<sha>/{liff-app,backend}; <dir>/current
// -> its liff-app and <dir>/current-backend -> its backend (each swapped
// atomically with a rename). backend/ links node_modules and .env from the repo.
// <dir> is LIFF_RELEASE_DIR or ~/expense-tracker-release. The last 5 are kept.
// A release never prunes the one current-backend pointed at before the swap, nor one a live process runs
// (index.js writes <release>/RUNNING with its pid). After a release, a launchd crash-restart starts the NEW
// backend, so release only when a restart is OK.
// The app needs no restart; a backend change needs a prod restart
// (launchctl kickstart -k gui/$(id -u)/com.expensetracker.backend), owner's OK.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.join(__dirname, '..', '..');
const DIR = process.env.LIFF_RELEASE_DIR || path.join(os.homedir(), 'expense-tracker-release');
const RELEASES = path.join(DIR, 'releases');
const CURRENT = path.join(DIR, 'current');
const CURRENT_BACKEND = path.join(DIR, 'current-backend');
const KEEP = 5;

const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8' }).trim();
const list = () => (fs.existsSync(RELEASES) ? fs.readdirSync(RELEASES).filter((n) => /^\d{14}-[0-9a-f]+$/.test(n)).sort() : []);
const live = () => { try { return path.basename(path.dirname(fs.readlinkSync(CURRENT))); } catch { return null; } }; // current -> releases/<name>/liff-app
const backendLive = () => { try { return path.basename(path.dirname(fs.readlinkSync(CURRENT_BACKEND))); } catch { return null; } }; // current-backend -> releases/<name>/backend
// A release whose backend a live process runs (index.js writes <release>/RUNNING = its pid at startup).
const running = (name) => {
  try { const pid = Number(fs.readFileSync(path.join(RELEASES, name, 'RUNNING'), 'utf8').trim()); if (!pid) return false; process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};
const info = (name) => { try { return JSON.parse(fs.readFileSync(path.join(RELEASES, name, 'RELEASE.json'), 'utf8')); } catch { return null; } };

function swap(link, target) {
  const tmp = path.join(DIR, `.${path.basename(link)}-${process.pid}`);
  fs.rmSync(tmp, { force: true });
  fs.symlinkSync(target, tmp);
  fs.renameSync(tmp, link); // atomic: a request sees the old or the new copy, never neither
}
function pointAt(name) {
  swap(CURRENT, path.join('releases', name, 'liff-app'));
  // Releases made before the backend was pinned have no backend/: leave current-backend as it is.
  if (fs.existsSync(path.join(RELEASES, name, 'backend', 'index.js'))) swap(CURRENT_BACKEND, path.join('releases', name, 'backend'));
  else console.warn(`note: ${name} has no backend copy; current-backend left unchanged`);
}

function release(ref = 'HEAD') {
  const sha = git('rev-parse', '--short', `${ref}^{commit}`);
  const dirty = git('status', '--porcelain', '--', 'liff-app', 'backend');
  if (dirty && ref === 'HEAD') console.warn(`note: uncommitted changes are NOT shipped:\n${dirty}`);
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const name = `${stamp}-${sha}`;
  const dest = path.join(RELEASES, name);
  fs.mkdirSync(dest, { recursive: true, mode: 0o755 });
  const tar = execFileSync('git', ['archive', '--format=tar', `${ref}^{commit}`, 'liff-app', 'backend'], { cwd: REPO, maxBuffer: 512 * 1024 * 1024 });
  execFileSync('tar', ['-x', '-C', dest], { input: tar });
  const index = path.join(dest, 'liff-app', 'index.html');
  if (!fs.existsSync(index)) throw new Error(`no liff-app/index.html at ${ref}`);
  if (!fs.existsSync(path.join(dest, 'backend', 'index.js'))) throw new Error(`no backend/index.js at ${ref}`);
  // The backend copy uses the repo's installed packages and secrets (never copied).
  fs.symlinkSync(path.join(REPO, 'backend', 'node_modules'), path.join(dest, 'backend', 'node_modules'));
  fs.symlinkSync(path.join(REPO, 'backend', '.env'), path.join(dest, 'backend', '.env'));
  // Check it loads before going live (syntax and requires), without starting the server.
  execFileSync(process.execPath, ['-e', "process.env.DISABLE_CRON='1';require('./controllers/lineWebhookController');require('./services/aiCall');require('./routes/userRoutes');"], { cwd: path.join(dest, 'backend'), stdio: 'pipe' });
  const version = (fs.readFileSync(index, 'utf8').match(/app\.js\?v=([0-9a-z]+)/) || [])[1] || null;
  fs.writeFileSync(path.join(dest, 'RELEASE.json'), `${JSON.stringify({ commit: git('rev-parse', `${ref}^{commit}`), ref, version, at: new Date().toISOString() }, null, 2)}\n`);
  const previous = live();
  const previousBackend = backendLive(); // what the running backend may still be using (before a restart)
  pointAt(name);
  // Never prune: what current or current-backend points at (before or after the swap), or a release a live process runs.
  const keep = new Set([name, previous, previousBackend, live(), backendLive()].filter(Boolean));
  for (const old of list().slice(0, -KEEP)) if (!keep.has(old) && !running(old)) fs.rmSync(path.join(RELEASES, old), { recursive: true, force: true });
  console.log(`released ${name} (v=${version})${previous ? `, was ${previous}` : ''}`);
  console.log(`live at ${CURRENT}; backend copy at ${CURRENT_BACKEND} (restart prod to run it)`);
}

function status() {
  const name = live();
  if (!name) { console.log(`nothing released yet (${CURRENT} missing). Run: npm run release`); return; }
  const r = info(name) || {};
  console.log(`live: ${name} (v=${r.version}, released ${r.at})`);
  const head = git('rev-parse', 'HEAD');
  const changed = r.commit && r.commit !== head ? git('diff', '--stat', r.commit, head, '--', 'liff-app') : '';
  console.log(changed ? `HEAD has unreleased liff-app changes:\n${changed}` : 'HEAD has no unreleased liff-app changes');
  const backendChanged = r.commit && r.commit !== head ? git('diff', '--stat', r.commit, head, '--', 'backend') : '';
  const bl = backendLive();
  console.log(`backend copy: ${bl || 'none (prod runs the working tree)'}`);
  if (backendChanged) console.log(`HEAD has backend changes since that release (need a release and a restart):\n${backendChanged.split('\n').slice(-1)[0]}`);
  console.log(`kept: ${list().join(', ')}`);
}

function rollback() {
  const all = list();
  const i = all.indexOf(live());
  if (i <= 0) throw new Error('no earlier release to roll back to');
  pointAt(all[i - 1]);
  console.log(`rolled back to ${all[i - 1]} (was ${all[i]})`);
}

try {
  const arg = process.argv[2];
  if (arg === 'status') status();
  else if (arg === 'rollback') rollback();
  else release(arg);
} catch (e) {
  console.error(`release failed: ${e.message}`);
  process.exit(1);
}
