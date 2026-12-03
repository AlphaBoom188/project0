#!/usr/bin/env node
// Test runner. Suites are plain Node scripts that print "PASS: ..." / "FAIL: ..."
// lines and exit non-zero on failure; this runs them one at a time (they share
// the real Supabase project, so never in parallel) and summarizes.
//
//   npm test                  api + liff suites (free)
//   npm test -- bills         only suites whose path contains "bills"
//   npm run test:openai       suites that make real OpenAI calls (costs a few cents)
//   npm test -- -v            print every suite's full output
//
// Needs the backend running (npm start) -- suites go through the real HTTP API.
// The liff suites drive the installed Google Chrome via playwright-core.
//
// Leftovers: a suite stopped part-way skips its own cleanup, and its test_
// users then live on in the real database (their reminders even try to push).
// scripts/test-cleanup.js runs at the start (test_ users 60+ minutes old) and
// at the end or on Ctrl-C/kill (test_ users created during this run).
// TEST_CLEANUP=off skips both, e.g. to inspect a failed suite's data.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { BASE } = require('./lib');

const args = process.argv.slice(2);
const verbose = args.includes('-v');
const groupArg = args.find((a) => a.startsWith('--group='));
const groups = groupArg ? groupArg.slice('--group='.length).split(',') : ['api', 'liff'];
const filters = args.filter((a) => !a.startsWith('-'));

const suites = groups.flatMap((group) => {
  const dir = path.join(__dirname, group);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join(group, f));
}).filter((rel) => filters.length === 0 || filters.some((f) => rel.includes(f)));

// Each suite runs in its own process group, so a timeout also kills the
// Chrome it launched. (spawnSync's timeout killed only the Node process; the
// browser kept the output pipe open and the whole run stalled.)
// The two fake-microphone suites time out on a busy machine (WebAudio in
// headless Chrome) but pass alone: one failure is retried after the rest of
// the run, and only the retry counts.
const RETRY_ONCE = ['liff/voice_entry', 'liff/listening_sheet'];
const SUITE_TIMEOUT_MS = 10 * 60 * 1000; // qa-seed suites take ~4 min on a slow Supabase day
const RUN_STARTED = new Date(Date.now() - 60000).toISOString(); // a minute of slack for clock skew with the DB
function testCleanup(label, ...cleanupArgs) {
  if (process.env.TEST_CLEANUP === 'off') return;
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'test-cleanup.js'), ...cleanupArgs, '--keep', 'test_qa'], { encoding: 'utf8', timeout: 5 * 60 * 1000 });
  const summary = `${r.stdout || ''}${r.stderr || ''}`.split('\n').filter((l) => l && !l.startsWith('◇')).join(' / ');
  if (r.status !== 0 || !/test users: 0,/.test(summary)) console.log(`[cleanup ${label}] ${summary || `exit ${r.status}`}`);
}
let currentChild = null;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (currentChild) { try { process.kill(-currentChild.pid, 'SIGKILL'); } catch { /* gone */ } }
    testCleanup('after interrupt', '--since', RUN_STARTED);
    process.exit(130);
  });
}
function runSuite(rel) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, rel)], { cwd: __dirname, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    currentChild = child;
    let out = '';
    let timedOut = false;
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const killGroup = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } };
    const timer = setTimeout(() => { timedOut = true; killGroup(); }, SUITE_TIMEOUT_MS);
    child.on('exit', (status) => {
      clearTimeout(timer);
      killGroup(); // a browser the suite left behind
      // Let the pipes drain, but never wait on them for long.
      const done = () => resolve({ status: timedOut ? null : status, out, timedOut });
      const fallback = setTimeout(done, 2000);
      child.on('close', () => { clearTimeout(fallback); done(); });
    });
  });
}

(async () => {
  try {
    const res = await fetch(`${BASE}/health`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (error) {
    console.error(`Backend not reachable at ${BASE} (${error.message}). Start it first: npm start`);
    process.exit(1);
  }
  if (suites.length === 0) {
    console.error(`No suites matched (groups: ${groups.join(', ')}; filter: ${filters.join(' ') || 'none'}).`);
    process.exit(1);
  }

  testCleanup('stale', '--min-age', '60');
  const results = [];
  const retryLater = [];
  const runOne = async (rel, note = '') => {
    const started = Date.now();
    const run = await runSuite(rel);
    const out = run.out;
    const passed = (out.match(/^PASS/gm) || []).length;
    const failedLines = out.split('\n').filter((l) => l.startsWith('FAIL'));
    const ok = run.status === 0 && failedLines.length === 0 && passed > 0;
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    if (!ok && !note && RETRY_ONCE.some((r) => rel.includes(r))) {
      console.log(`wait  ${rel}  (${failedLines.length} failed, ${secs}s; retried once at the end)`);
      retryLater.push(rel);
      return;
    }
    results.push({ rel, ok, passed, failed: failedLines.length });
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${rel}  (${passed} passed${failedLines.length ? `, ${failedLines.length} failed` : ''}, ${secs}s${note})`);
    if (verbose) console.log(out.replace(/^/gm, '      '));
    else if (!ok) {
      const detail = failedLines.length ? failedLines : out.trim().split('\n').slice(-8);
      console.log(detail.map((l) => `      ${l}`).join('\n'));
      if (run.timedOut) console.log(`      timed out after ${SUITE_TIMEOUT_MS / 60000} minutes`);
    }
  };
  for (const rel of suites) await runOne(rel);
  for (const rel of retryLater) await runOne(rel, ', retry');

  currentChild = null;
  testCleanup('end of run', '--since', RUN_STARTED);
  const failedSuites = results.filter((r) => !r.ok);
  const totalPassed = results.reduce((n, r) => n + r.passed, 0);
  console.log(`\n${results.length - failedSuites.length}/${results.length} suites passed, ${totalPassed} checks passed.`);
  process.exit(failedSuites.length ? 1 : 0);
})();
