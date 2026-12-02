// Per-category "Alert me at 80%" (migration 034): off by default (100% only),
// on -> one heads-up when an expense crosses 80%, then "over" at 100%.
// Before 034 is applied, turning it on answers 503 migration_needed and saves
// still work.
const { BASE } = require('../lib');
const { createClient } = require('@supabase/supabase-js');

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const U = `test_a80_${Date.now().toString(36)}`;
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const api = async (path, method = 'GET', body) => {
  const res = await fetch(`${BASE}/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
const spend = (categoryId, amount) => api(`/transactions/${U}`, 'POST', { category_id: categoryId, amount, type: 'expense', transaction_date: new Date().toISOString(), channel: 'liff' });

(async () => {
  try {
    await api('/users', 'POST', { line_user_id: U, display_name: 'A80' });
    const hasColumn = !(await db.from('categories').select('alert_at_80').limit(1)).error;
    const mk = async (name) => (await api(`/categories/${U}`, 'POST', { name, type: 'expense', budget_amount: 100, budget_period: 'monthly' })).body.category;

    // Off (default): 85 crosses 80% silently.
    const off = await mk('A80 Off');
    assert((await spend(off.id, 85)).body.budget_alert === null, 'alert off: crossing 80% gives no alert');
    const offOver = (await spend(off.id, 20)).body.budget_alert;
    assert(offOver?.level === 'over' && offOver.totalSpent === 105, `alert off: 100% still alerts with level "over" (got ${JSON.stringify(offOver)})`);

    const bad = await api(`/categories/${U}/${off.id}`, 'PUT', { alert_at_80: 'yes' });
    assert(bad.status === 400, `alert_at_80 must be a boolean (got ${bad.status})`);

    const on = await mk('A80 On');
    const put = await api(`/categories/${U}/${on.id}`, 'PUT', { alert_at_80: true });
    if (!hasColumn) {
      assert(put.status === 503 && put.body.code === 'migration_needed', `before migration 034: 503 migration_needed (got ${put.status})`);
      assert((await spend(on.id, 85)).status === 201, 'before migration 034: saves still work');
    } else {
      assert(put.status === 200 && put.body.category.alert_at_80 === true, 'PUT alert_at_80: true saves');
      assert((await api(`/categories/${U}`)).body.categories.find((c) => c.id === on.id)?.alert_at_80 === true, 'GET categories returns alert_at_80');
      assert((await spend(on.id, 50)).body.budget_alert === null, 'alert on: 50% gives no alert');
      const warn = (await spend(on.id, 35)).body.budget_alert;
      assert(warn?.level === 'warning' && warn.totalSpent === 85 && warn.categoryName === 'A80 On', `alert on: crossing 80% gives a "warning" (got ${JSON.stringify(warn)})`);
      assert((await spend(on.id, 5)).body.budget_alert === null, 'alert on: no repeat while between 80% and 100%');
      assert((await spend(on.id, 15)).body.budget_alert?.level === 'over', 'alert on: crossing 100% says "over"');

      const jump = await mk('A80 Jump');
      await api(`/categories/${U}/${jump.id}`, 'PUT', { alert_at_80: true });
      assert((await spend(jump.id, 120)).body.budget_alert?.level === 'over', 'one expense past both lines says "over" only');

      const back = await api(`/categories/${U}/${on.id}`, 'PUT', { alert_at_80: false });
      assert(back.status === 200 && back.body.category.alert_at_80 === false, 'turning it off saves');
    }
  } catch (e) {
    assert(false, `threw: ${e.message}`);
  } finally {
    await db.from('transactions').delete().eq('line_user_id', U);
    await db.from('categories').delete().eq('line_user_id', U);
    await db.from('users').delete().eq('line_user_id', U);
  }
  process.exit(failures ? 1 : 0);
})();
