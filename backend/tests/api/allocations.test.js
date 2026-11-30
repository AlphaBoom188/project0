// Allocate (migration 028): 200 -> 150 + 30 leaves ฿20; over-allocation and
// over-balance are blocked; Undo reverses every transfer and balance; saved
// splits. Before migration 028 the API answers 503 migration_needed (checked,
// the rest skipped).
const { BASE } = require('../lib');

const U = `test_alloc_${Date.now().toString(36)}`;
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const api = (p, o = {}) => fetch(`${BASE}/api${p}`, { headers: { 'Content-Type': 'application/json' }, ...o, body: o.body ? JSON.stringify(o.body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const del = () => api(`/users/${U}`, { method: 'DELETE', body: { confirm: 'DELETE' } }).catch(() => {});

(async () => {
  await api('/users', { method: 'POST', body: { line_user_id: U, display_name: 'Alloc' } });
  const mk = async (name, type, balance) => (await api(`/accounts/${U}`, { method: 'POST', body: { account_name: name, account_type: type, balance } })).body.account;
  const kbank = await mk('KBank', 'bank', 200);
  const save = await mk('Savings', 'bank', 0);
  const card = await mk('Card', 'credit_card', 0);
  const bal = async () => Object.fromEntries((await api(`/accounts/${U}`)).body.accounts.map((a) => [a.account_name, Number(a.balance)]));

  const first = await api(`/allocations/${U}`);
  if (first.status === 503) {
    assert(first.body.code === 'migration_needed', 'before migration 028: 503 migration_needed');
    await del();
    process.exit(failures ? 1 : 0);
  }

  let r = await api(`/allocations/${U}`, { method: 'POST', body: { from_account_id: kbank.id, total: 200, parts: [{ kind: 'account', id: save.id, amount: 150 }, { kind: 'account', id: card.id, amount: 60 }] } });
  assert(r.status === 400 && /more than/.test(r.body.error), `parts over the amount are blocked (got ${r.status} ${r.body.error})`);
  r = await api(`/allocations/${U}`, { method: 'POST', body: { from_account_id: kbank.id, total: 500, parts: [{ kind: 'account', id: save.id, amount: 450 }] } });
  assert(r.status === 400 && /only has/.test(r.body.error), 'over the account balance is blocked');
  r = await api(`/allocations/${U}`, { method: 'POST', body: { from_account_id: kbank.id, total: 200, parts: [{ kind: 'account', id: kbank.id, amount: 10 }] } });
  assert(r.status === 400, 'cannot move to the source account');

  r = await api(`/allocations/${U}`, { method: 'POST', body: { from_account_id: kbank.id, total: 200, parts: [{ kind: 'account', id: save.id, amount: 150 }, { kind: 'account', id: card.id, amount: 30 }] } });
  assert(r.status === 201 && r.body.stays === 20 && r.body.allocation.transactions.length === 2, `200 -> 150 + 30: two transfers, ฿20 stays (got ${r.status} ${JSON.stringify(r.body.stays)})`);
  let b = await bal();
  assert(b.KBank === 20 && b.Savings === 150 && b.Card === 30, `balances moved (got ${JSON.stringify(b)})`);
  const { body: hist } = await api(`/transactions/${U}`);
  assert(hist.transactions.filter((t) => t.allocation_id === r.body.allocation.id).length === 2, 'the transfers carry the allocation id');

  const undo = await api(`/allocations/${U}/${r.body.allocation.id}`, { method: 'DELETE' });
  b = await bal();
  assert(undo.status === 200 && undo.body.undone === 2 && b.KBank === 200 && b.Savings === 0 && b.Card === 0, `Undo reverses every transfer and balance (got ${JSON.stringify(b)})`);
  assert((await api(`/allocations/${U}/${r.body.allocation.id}`)).status === 404, 'the allocation is gone');

  const t = await api(`/allocations/${U}/templates`, { method: 'POST', body: { name: 'Payday split', mode: 'percent', rows: [{ kind: 'account', id: save.id, value: 70 }, { kind: 'account', id: card.id, value: 30 }] } });
  assert(t.status === 201 && (await api(`/allocations/${U}/templates`)).body.templates.length === 1, 'a saved split');
  await api(`/allocations/${U}/templates/${t.body.template.id}`, { method: 'DELETE' });
  assert((await api(`/allocations/${U}/templates`)).body.templates.length === 0, 'and removed');
  assert((await api(`/allocations/${U}/not-a-uuid`)).status === 400, 'a malformed id gets 400');

  await del();
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e); await del(); process.exit(1); });
