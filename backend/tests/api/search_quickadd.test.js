// Home's "Search everything" (GET /api/search/:u) and quick add
// (POST /api/voice/:u/parse-text). Plain entries are read by the local parser
// (no OpenAI); "remind ..." is flagged for Tasks; nothing is written.
const { BASE } = require('../lib');

const U = `test_srch_${Date.now().toString(36)}`;
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const api = (p, o = {}) => fetch(`${BASE}/api${p}`, { headers: { 'Content-Type': 'application/json' }, ...o, body: o.body ? JSON.stringify(o.body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const del = () => api(`/users/${U}`, { method: 'DELETE', body: { confirm: 'DELETE' } }).catch(() => {});

(async () => {
  await api('/users', { method: 'POST', body: { line_user_id: U, display_name: 'Search' } });
  const { body: { categories } } = await api(`/categories/${U}?type=expense`);
  const food = categories.find((c) => c.name === 'Food');
  await api(`/transactions/${U}`, { method: 'POST', body: { type: 'expense', amount: 75, category_id: food.id, description: 'Pad thai at Thipsamai', transaction_date: new Date().toISOString() } });
  await api(`/notes/${U}`, { method: 'POST', body: { body: 'Thipsamai opens at 5pm', note_date: new Date().toISOString().slice(0, 10) } });

  // --- Search ---
  let r = await api(`/search/${U}?q=thipsamai`);
  const keys = (r.body.groups || []).map((g) => g.key);
  assert(r.status === 200 && keys.includes('entries') && keys.includes('tasks'), `finds the entry and the note, grouped (got ${JSON.stringify(keys)})`);
  const entry = r.body.groups.find((g) => g.key === 'entries').items[0];
  assert(entry.title === 'Pad thai at Thipsamai' && entry.amount === 75 && r.body.groups.every((g) => g.items.length <= 20), 'entry rows carry title and amount; at most 20 per group');
  r = await api(`/search/${U}?q=t`);
  assert(r.status === 200 && r.body.groups.length === 0, 'one letter: nothing searched');
  r = await api(`/search/${U}?q=${encodeURIComponent('%_')}`);
  assert(r.status === 200 && r.body.groups.length === 0, 'wildcards are literal');

  // --- Quick add parse ---
  r = await api(`/voice/${U}/parse-text`, { method: 'POST', body: { text: 'coffee 60' } });
  assert(r.status === 200 && r.body.kind === 'entry' && r.body.entry.amount === 60 && r.body.entry.type === 'expense' && r.body.entry.category_name === 'Food' && r.body.entry.source === 'local', `"coffee 60": expense, Food, read locally (got ${JSON.stringify(r.body)})`);
  r = await api(`/voice/${U}/parse-text`, { method: 'POST', body: { text: 'refund 1200' } });
  assert(r.body.entry && r.body.entry.type === 'income' && r.body.entry.amount === 1200, '"refund 1200": income');
  r = await api(`/voice/${U}/parse-text`, { method: 'POST', body: { text: 'Ann 500', type: 'income' } });
  assert(r.body.entry && r.body.entry.type === 'income' && r.body.entry.amount === 500 && r.body.entry.description === 'Ann', '"Ann 500" on the Income switch: income from Ann');
  r = await api(`/voice/${U}/parse-text`, { method: 'POST', body: { text: 'remind me to pay rent tomorrow' } });
  assert(r.body.kind === 'reminder', '"remind ..." is a reminder for Tasks');
  r = await api(`/voice/${U}/parse-text`, { method: 'POST', body: {} });
  assert(r.status === 400, 'empty text: 400');
  const { body: list } = await api(`/transactions/${U}`);
  assert(list.transactions.length === 1, 'parsing writes nothing');

  await del();
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e); await del(); process.exit(1); });
