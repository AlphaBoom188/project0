#!/usr/bin/env node
// Erase what test runs left behind in the real database: every `test_` user
// (the same erase as DELETE /api/users/:u, services/accountErase.js) and the
// LINE groups whose members were all `test_` users (the group seed).
// A suite stopped part-way (killed run, suite timeout, laptop asleep) skips
// its own cleanup; tests/run.js calls this at the start and end of a run.
//
//   npm run test:cleanup                    every test_ user
//   node scripts/test-cleanup.js --min-age 60   only ones created 60+ min ago
//   node scripts/test-cleanup.js --since <ISO>  only ones created after a time
//   ... --prefix test_xyz_                  only ids with this (test_) prefix
//   ... --keep test_qa                      never this id or ids starting with it plus _ (repeatable; the runner keeps the manual-QA users)
//   ... --dry-run                           list, delete nothing
//
// Never touches anything else: random U<hex> ids from in-process webhook
// tests look like real LINE ids, so they are not cleaned here.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
const supabase = require('../config/supabase');
const { eraseAccount } = require('../services/accountErase');

const arg = (name) => { const i = process.argv.indexOf(name); return i === -1 ? null : process.argv[i + 1]; };
const PREFIX = arg('--prefix') || 'test_';
if (!PREFIX.startsWith('test_')) { console.error('--prefix must start with test_'); process.exit(2); }
const dryRun = process.argv.includes('--dry-run');
const minAge = Number(arg('--min-age') || 0);
const since = arg('--since');
const keep = new Set(process.argv.flatMap((a, i) => (process.argv[i - 1] === '--keep' ? [a] : [])));

async function cleanup() {
  let query = supabase.from('users').select('line_user_id, created_at').like('line_user_id', `${PREFIX}%`);
  if (minAge > 0) query = query.lt('created_at', new Date(Date.now() - minAge * 60000).toISOString());
  if (since) query = query.gte('created_at', since);
  const { data: users, error } = await query;
  if (error) throw error;
  const kept = (id) => keep.has(id) || [...keep].some((k) => id.startsWith(`${k}_`)); // test_qa keeps test_qa_ann, test_qa_new...
  const ids = users.map((u) => u.line_user_id).filter((id) => id.startsWith(PREFIX) && !kept(id)); // belt and braces

  // Groups where every member (including ones who left) is a test user.
  const { data: rows, error: mErr } = await supabase.from('line_group_members').select('group_id, line_user_id').in('group_id',
    ((await supabase.from('line_group_members').select('group_id').in('line_user_id', ids.length ? ids : ['-'])).data || []).map((r) => r.group_id));
  if (mErr) throw mErr;
  const byGroup = new Map();
  for (const r of rows || []) byGroup.set(r.group_id, [...(byGroup.get(r.group_id) || []), r.line_user_id]);
  const groups = [...byGroup].filter(([, members]) => members.every((m) => m.startsWith(PREFIX))).map(([g]) => g); // a group with any real (or other-prefix) member stays

  console.log(`${dryRun ? '[dry run] ' : ''}test users: ${ids.length}, test-only groups: ${groups.length}`);
  if (dryRun) { for (const id of ids) console.log(`  ${id}`); return; }
  let erased = 0;
  let failed = 0;
  for (const id of ids) {
    try { await eraseAccount(id); erased += 1; } catch (e) { failed += 1; console.error(`  could not erase ${id}: ${e.message}`); }
  }
  let groupsDeleted = 0;
  if (groups.length) {
    const { error: gErr } = await supabase.from('line_groups').delete().in('group_id', groups);
    if (gErr) { failed += 1; console.error(`  could not delete groups: ${gErr.message}`); } else groupsDeleted = groups.length;
  }
  console.log(`erased ${erased} users, ${groupsDeleted} groups${failed ? `, ${failed} failures` : ''}`);
  if (failed) process.exitCode = 1;
}

cleanup().catch((e) => { console.error(`test cleanup failed: ${e.message}`); process.exit(1); });
