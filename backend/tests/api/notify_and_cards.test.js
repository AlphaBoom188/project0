// Per-type notification switches (PATCH /users/:u/preferences notify_off) and
// credit-card details on accounts (credit_limit, due_day), both migration 036.
// Before 036 is applied the writes answer 503 migration_needed and everything
// else keeps working; after, they save. Also services/notifyPrefs.js.
const { BASE, BACKEND } = require('../lib');
const notifyPrefs = require(`${BACKEND}/services/notifyPrefs.js`);

let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const call = (method, p, body) => fetch(`${BASE}/api${p}`, {
  method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const U = `test_notify_${Date.now().toString(36)}`;

(async () => {
  try {
    await call('POST', '/users', { line_user_id: U, display_name: 'Notify Test' });

    // --- notify_off ---
    let r = await call('PATCH', `/users/${U}/preferences`, { notify_off: ['budget', 'loud'] });
    assert(r.status === 400 && /notify_off/.test(r.body.error), `an unknown type is refused (got ${r.status})`);
    r = await call('PATCH', `/users/${U}/preferences`, { notify_off: 'digest' });
    assert(r.status === 400, 'notify_off must be a list');
    r = await call('PATCH', `/users/${U}/preferences`, { notify_off: ['digest', 'nudges', 'digest'] });
    const migrated = r.status === 200;
    assert(migrated || (r.status === 503 && r.body.code === 'migration_needed'), `saves, or says migration 036 is needed (got ${r.status} ${r.body.code || ''})`);
    if (migrated) {
      assert(JSON.stringify(r.body.user.notify_off) === '["digest","nudges"]', `stored once each (got ${JSON.stringify(r.body.user.notify_off)})`);
      const muted = await notifyPrefs.mutedFor('digest', [U, 'test_nobody_here']);
      assert(muted.has(U) && muted.size === 1, 'mutedFor finds who turned the digest off');
      assert(!(await notifyPrefs.wants(U, 'digest')) && (await notifyPrefs.wants(U, 'budget')), 'wants: digest off, budget alerts still on');
      r = await call('PATCH', `/users/${U}/preferences`, { notify_off: [] });
      assert(r.status === 200 && r.body.user.notify_off.length === 0, 'an empty list turns everything back on');
    } else {
      assert((await notifyPrefs.mutedFor('digest', [U])).size === 0 && (await notifyPrefs.wants(U, 'digest')), 'before 036 nobody is muted');
    }
    r = await call('PATCH', `/users/${U}/preferences`, { notifications_enabled: true });
    assert(r.status === 200, 'the other preferences still save');

    // --- accounts: credit_limit, due_day ---
    r = await call('POST', `/accounts/${U}`, { account_name: 'Test card', account_type: 'credit_card', credit_limit: -5 });
    assert(r.status === 400 && /credit_limit/.test(r.body.error), 'a negative limit is refused');
    r = await call('POST', `/accounts/${U}`, { account_name: 'Test card', account_type: 'credit_card', due_day: 40 });
    assert(r.status === 400 && /due_day/.test(r.body.error), 'a due day past 31 is refused');
    r = await call('POST', `/accounts/${U}`, { account_name: 'Test card', account_type: 'credit_card', balance: -1200, account_number_masked: '•••4417' });
    assert(r.status === 201 && r.body.account.account_number_masked === '•••4417', 'a card without details saves either way');
    const id = r.body.account.id;
    r = await call('PUT', `/accounts/${U}/${id}`, { credit_limit: 60000, due_day: 22, account_name: 'Test card 2' });
    if (migrated) {
      assert(r.status === 200 && Number(r.body.account.credit_limit) === 60000 && r.body.account.due_day === 22 && r.body.account.account_name === 'Test card 2', `limit and due day saved (got ${r.status} ${JSON.stringify(r.body.account)})`);
      r = await call('PUT', `/accounts/${U}/${id}`, { credit_limit: null, due_day: '' });
      assert(r.status === 200 && r.body.account.credit_limit === null && r.body.account.due_day === null, 'null and empty clear them');
    } else {
      assert(r.status === 503 && r.body.code === 'migration_needed', `before 036: 503 migration_needed (got ${r.status})`);
    }
    r = await call('PUT', `/accounts/${U}/${id}`, { account_name: 'Renamed' });
    assert(r.status === 200 && r.body.account.account_name === 'Renamed', 'plain edits still work');
    r = await call('PUT', `/accounts/${U}/${id}`, {});
    assert(r.status === 400, 'an empty edit is refused');
  } catch (error) {
    assert(false, `crashed: ${error.message}`);
  } finally {
    await call('DELETE', `/users/${U}`, { confirm: 'DELETE' });
  }
  process.exit(failures ? 1 : 0);
})();
