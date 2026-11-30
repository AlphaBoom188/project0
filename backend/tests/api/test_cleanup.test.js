// scripts/test-cleanup.js against the real database, on its own prefix so it
// never touches another suite's users: --min-age spares fresh users, a run
// erases test users (rows and seed groups), a group with a non-matching
// member stays, and a non-test prefix is refused.
const { BACKEND, FIXTURES } = require('../lib');
const { execFileSync, spawnSync } = require('child_process');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const { seedGroups } = require(`${FIXTURES}/groupSeed.js`);

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const PREFIX = `test_tc${crypto.randomBytes(3).toString('hex')}`;
const SCRIPT = path.join(BACKEND, 'scripts', 'test-cleanup.js');
const run = (...args) => execFileSync(process.execPath, [SCRIPT, '--prefix', `${PREFIX}_`, ...args], { encoding: 'utf8', timeout: 180000 });
const count = async (table, column, value) => (await db.from(table).select(column, { count: 'exact', head: true }).eq(column, value)).count;

let seed;
let keeper;
(async () => {
  seed = await seedGroups(db, { prefix: PREFIX });
  const { ids, G, R } = seed;
  // A second group that also has a member outside the prefix: it must survive.
  keeper = `test_keep${crypto.randomBytes(3).toString('hex')}`;
  const K = `C${crypto.randomBytes(16).toString('hex')}`;
  await db.from('users').insert({ line_user_id: keeper, display_name: 'Keeper' });
  await db.from('line_groups').insert({ group_id: K, name: 'Mixed', source_type: 'group' });
  await db.from('line_group_members').insert([{ group_id: K, line_user_id: ids.A, display_name: 'Ann' }, { group_id: K, line_user_id: keeper, display_name: 'Keeper' }]);

  // --min-age spares users created just now.
  const dry = run('--min-age', '60', '--dry-run');
  assert(/test users: 0,/.test(dry), `--min-age 60 skips fresh users (got ${dry.trim().split('\n').pop()})`);
  const listed = run('--dry-run');
  assert(/test users: 3, test-only groups: 2/.test(listed) && Object.values(ids).every((id) => listed.includes(id)), `dry run lists the 3 users and 2 test-only groups (got ${listed.split('\n').find((l) => l.includes('test users'))})`);
  assert(await count('users', 'line_user_id', ids.A) === 1, 'dry run deletes nothing');

  const out = run();
  assert(/erased 3 users, 2 groups/.test(out), `run erases 3 users and 2 groups (got ${out.trim().split('\n').pop()})`);
  const left = await Promise.all(Object.values(ids).map((id) => count('users', 'line_user_id', id)));
  assert(left.every((n) => n === 0), 'the test users are gone');
  assert(await count('line_groups', 'group_id', G) === 0 && await count('line_groups', 'group_id', R) === 0, 'their seed groups are gone (bills cascade)');
  assert(await count('group_expenses', 'group_id', G) === 0, 'and the bills with them');
  assert(await count('line_groups', 'group_id', K) === 1 && await count('users', 'line_user_id', keeper) === 1, 'a group with a member outside the prefix stays, with that member');

  const refused = spawnSync(process.execPath, [SCRIPT, '--prefix', 'U', '--dry-run'], { encoding: 'utf8' });
  assert(refused.status === 2 && /must start with test_/.test(refused.stderr), 'a prefix that is not test_ is refused');

  await db.from('line_groups').delete().eq('group_id', K);
  await db.from('users').delete().eq('line_user_id', keeper);
  process.exit(failures ? 1 : 0);
})().catch(async (e) => {
  console.error(e.message);
  if (seed) await seed.cleanup().catch(() => {});
  if (keeper) await db.from('users').delete().eq('line_user_id', keeper);
  process.exit(1);
});
