#!/usr/bin/env node
// Ship the LIFF app to phones. Production serves a pinned copy of liff-app/
// (LIFF_DIR, set only in the launchd agent), so edits in the working tree
// never reach phones until they are released:
//
//   npm run release              export the COMMITTED liff-app/ at HEAD
//   npm run release -- <ref>     ...at another commit/branch/tag
//   npm run release -- status    what is live, and whether HEAD differs
//   npm run release -- rollback  point back at the previous release
//
// Layout: <dir>/releases/<yyyymmddhhmmss>-<sha>/liff-app, and <dir>/current ->
// one of them (swapped atomically with a rename). <dir> is LIFF_RELEASE_DIR or
// ~/expense-tracker-release. The last 5 releases are kept. No restart needed.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.join(__dirname, '..', '..');
const DIR = process.env.LIFF_RELEASE_DIR || path.join(os.homedir(), 'expense-tracker-release');
const RELEASES = path.join(DIR, 'releases');
const CURRENT = path.join(DIR, 'current');
const KEEP = 5;

const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8' }).trim();
const list = () => (fs.existsSync(RELEASES) ? fs.readdirSync(RELEASES).filter((n) => /^\d{14}-[0-9a-f]+$/.test(n)).sort() : []);
const live = () => { try { return path.basename(path.dirname(fs.readlinkSync(CURRENT))); } catch { return null; } }; // current -> releases/<name>/liff-app
const info = (name) => { try { return JSON.parse(fs.readFileSync(path.join(RELEASES, name, 'RELEASE.json'), 'utf8')); } catch { return null; } };

function pointAt(name) {
  const tmp = path.join(DIR, `.current-${process.pid}`);
  fs.rmSync(tmp, { force: true });
  fs.symlinkSync(path.join('releases', name, 'liff-app'), tmp);
  fs.renameSync(tmp, CURRENT); // atomic: a request sees the old or the new copy, never neither
}

function release(ref = 'HEAD') {
  const sha = git('rev-parse', '--short', `${ref}^{commit}`);
  const dirty = git('status', '--porcelain', '--', 'liff-app');
  if (dirty) console.warn(`note: uncommitted changes in liff-app/ are NOT shipped:\n${dirty}`);
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const name = `${stamp}-${sha}`;
  const dest = path.join(RELEASES, name);
  fs.mkdirSync(dest, { recursive: true, mode: 0o755 });
  const tar = execFileSync('git', ['archive', '--format=tar', `${ref}^{commit}`, 'liff-app'], { cwd: REPO, maxBuffer: 256 * 1024 * 1024 });
  execFileSync('tar', ['-x', '-C', dest], { input: tar });
  const index = path.join(dest, 'liff-app', 'index.html');
  if (!fs.existsSync(index)) throw new Error(`no liff-app/index.html at ${ref}`);
  const version = (fs.readFileSync(index, 'utf8').match(/app\.js\?v=([0-9a-z]+)/) || [])[1] || null;
  fs.writeFileSync(path.join(dest, 'RELEASE.json'), `${JSON.stringify({ commit: git('rev-parse', `${ref}^{commit}`), ref, version, at: new Date().toISOString() }, null, 2)}\n`);
  const previous = live();
  pointAt(name);
  for (const old of list().slice(0, -KEEP)) if (old !== previous) fs.rmSync(path.join(RELEASES, old), { recursive: true, force: true });
  console.log(`released ${name} (v=${version})${previous ? `, was ${previous}` : ''}`);
  console.log(`live at ${CURRENT}`);
}

function status() {
  const name = live();
  if (!name) { console.log(`nothing released yet (${CURRENT} missing). Run: npm run release`); return; }
  const r = info(name) || {};
  console.log(`live: ${name} (v=${r.version}, released ${r.at})`);
  const head = git('rev-parse', 'HEAD');
  const changed = r.commit && r.commit !== head ? git('diff', '--stat', r.commit, head, '--', 'liff-app') : '';
  console.log(changed ? `HEAD has unreleased liff-app changes:\n${changed}` : 'HEAD has no unreleased liff-app changes');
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
