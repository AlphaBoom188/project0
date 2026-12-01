// Group bills created and reminded from the app (POST /groups/:u/:group_id/bills,
// POST /groups/:u/bills/:bill_id/remind, GET /groups/:u/postable). In process:
// the real group router on an ephemeral loopback port (test_ ids skip the LINE
// token check there), the real DB, LINE pushes stubbed. Free: seeded users
// have no group_ledger_copies, so no personal copies and no OpenAI calls.
const { BACKEND } = require('../lib');
const crypto = require('crypto');
const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const { seedGroups } = require('../fixtures/groupSeed');

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

function stub(rel, exports) {
  const p = require.resolve(`${BACKEND}/${rel}`);
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}
let pushes = [];
stub('services/lineMessagingClient.js', {
  async replyText() {},
  async replyMessages() {},
  async pushMessages(to, messages) { pushes.push({ to, messages }); },
  async pushText() {},
  async getGroupMemberName() { return null; },
  async getGroupMemberProfile() { return null; },
  async getGroupName() { return 'Test Trip'; },
});

const ledger = require(`${BACKEND}/services/groupLedger.js`);
const app = express();
app.use(express.json());
app.use('/api/groups', require(`${BACKEND}/routes/groupRoutes.js`));

let failures = 0;
function assert(cond, label) {
  console.log(`${cond ? 'PASS' : 'FAIL'}: ${label}`);
  if (!cond) failures += 1;
}

let base;
async function call(method, path, body) {
  const r = await fetch(`${base}/api/groups${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await r.json(); } catch (_) { /* empty */ }
  return { status: r.status, body: json };
}

const outsider = `test_grp_out_${crypto.randomBytes(4).toString('hex')}`;
let seed;
const created = [];

async function cleanup() {
  if (seed) await seed.cleanup();
  await db.from('users').delete().eq('line_user_id', outsider);
}

(async () => {
  seed = await seedGroups(db, { prefix: 'test_gba' });
  const { ids, G, R } = seed;
  const { A, B, C } = ids;
  await db.from('users').insert({ line_user_id: outsider, display_name: 'Out' });
  // The bot was removed from the room: it's not postable.
  await db.from('line_groups').update({ is_active: false }).eq('group_id', R);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;

  try {
    // --- Which group? ---
    let r = await call('GET', `/${A}/postable`);
    const g = r.body && r.body.groups && r.body.groups.find((x) => x.group_id === G);
    assert(r.status === 200 && r.body.groups.length === 1 && g, `postable lists only the active group (got ${r.status} ${JSON.stringify(r.body && r.body.groups && r.body.groups.map((x) => x.group_id))})`);
    assert(g && g.name === 'Test Trip' && g.member_count === 3 && g.members.length === 3 && g.members.find((m) => m.line_user_id === A).is_me, 'postable group has its name, member count and members (me marked)');
    r = await call('GET', `/${outsider}/postable`);
    assert(r.status === 200 && r.body.groups.length === 0, 'someone in no groups gets an empty list');

    // --- Equal split, I'm in it ---
    pushes = [];
    r = await call('POST', `/${A}/${G}/bills`, { description: 'Dinner', amount: 900 });
    assert(r.status === 201 && r.body.bill && r.body.bill.amount === 900 && r.body.bill.shares.length === 3, `equal bill among everyone (got ${r.status} ${JSON.stringify(r.body)})`);
    if (r.body.bill) created.push(r.body.bill.id);
    const meShare = r.body.bill && r.body.bill.shares.find((s) => s.is_me);
    assert(meShare && meShare.share === 300 && meShare.status === 'owner' && r.body.bill.shares.filter((s) => s.status === 'unpaid').length === 2 && r.body.bill.unpaid_total === 600, 'include_me default: ฿300 each, my share paid, ฿600 to collect');
    assert(r.body.posted === true && pushes.length === 1 && pushes[0].to === G, 'posted once into the group');
    const [card, tag] = pushes[0] ? pushes[0].messages : [];
    assert(card && card.type === 'flex' && card.altText === 'Dinner ฿900 · Ann paid' && JSON.stringify(card).includes('?groupbill='), `push 1 = the bill card (got ${card && card.altText})`);
    const tagged = tag && tag.type === 'textV2' ? Object.values(tag.substitution).map((x) => x.mentionee.userId).sort() : [];
    assert(tagged.join() === [B, C].sort().join() && /your share of Dinner/.test(tag.text), 'push 2 = textV2 tagging Bo and Cee');
    const dinnerId = r.body.bill && r.body.bill.id;

    // --- Equal split, "I'm not in this bill", chosen people, due date ---
    pushes = [];
    r = await call('POST', `/${A}/${G}/bills`, { description: 'Taxi', amount: 101, participant_ids: [B, C, A], include_me: false, due_date: '2099-01-05' });
    const shares2 = r.body.bill ? r.body.bill.shares : [];
    assert(r.status === 201 && shares2.length === 2 && !shares2.some((s) => s.is_me) && shares2.map((s) => s.share).sort().join() === '50.5,50.5', `include_me false: only Bo and Cee, ฿50.50 each (got ${r.status} ${JSON.stringify(r.body)})`);
    if (r.body.bill) created.push(r.body.bill.id);
    const taxiDb = r.body.bill && (await ledger.getBill(r.body.bill.id));
    assert(taxiDb && !taxiDb.shares.find((s) => s.line_user_id === A) && taxiDb.status === 'open', 'stored without a share for me, open');
    const taxiCard = JSON.stringify(pushes[0] && pushes[0].messages[0]);
    const dueStored = r.body.bill && r.body.bill.due_date === '2099-01-05';
    assert(dueStored ? taxiCard.includes('Pay by 5 Jan') : r.body.bill && r.body.bill.due_date === null, `due date stored and on the card (or null before migration 031) (got ${r.body.bill && r.body.bill.due_date})`);

    // --- Split by amount ---
    r = await call('POST', `/${A}/${G}/bills`, { description: 'Groceries', amount: 500, split: 'amounts', amounts: { [A]: 100, [B]: 150, [C]: 249 } });
    assert(r.status === 400 && /add up to 499/.test(r.body.error), `amounts must sum to the total (got ${r.status} ${JSON.stringify(r.body)})`);
    pushes = [];
    r = await call('POST', `/${A}/${G}/bills`, { description: 'Groceries', amount: 500, split: 'amounts', amounts: { [A]: 100, [B]: 150, [C]: 250 } });
    assert(r.status === 201 && r.body.bill.shares.map((s) => `${s.share}`).sort().join() === '100,150,250' && r.body.split === 'amounts', `custom amounts saved (got ${r.status} ${JSON.stringify(r.body)})`);
    if (r.body.bill) created.push(r.body.bill.id);
    assert(pushes.length === 1 && JSON.stringify(pushes[0].messages[0]).includes('split by amount'), 'the card says split by amount');
    r = await call('POST', `/${A}/${G}/bills`, { description: 'X', amount: 100, split: 'amounts', include_me: false, amounts: { [A]: 50, [B]: 50 } });
    assert(r.status === 400, 'amounts with me in them but include_me false: 400');

    // --- Validation and access ---
    r = await call('POST', `/${A}/${G}/bills`, { description: 'Huge', amount: 1000001 });
    assert(r.status === 400, 'amount over 1,000,000: 400');
    r = await call('POST', `/${A}/${G}/bills`, { description: 'Zero', amount: 0 });
    assert(r.status === 400, 'amount 0: 400');
    r = await call('POST', `/${A}/${G}/bills`, { description: 'Stranger', amount: 100, participant_ids: [outsider] });
    assert(r.status === 400 && /member/.test(r.body.error), 'a participant outside the group: 400');
    r = await call('POST', `/${A}/${G}/bills`, { description: 'Past', amount: 100, due_date: '2020-01-01' });
    assert(r.status === 400, 'a due date in the past: 400');
    pushes = [];
    r = await call('POST', `/${outsider}/${G}/bills`, { description: 'Sneaky', amount: 100 });
    assert(r.status === 403 && pushes.length === 0, `non-member: 403, nothing posted (got ${r.status})`);
    r = await call('POST', `/${A}/C${crypto.randomBytes(16).toString('hex')}/bills`, { description: 'Nowhere', amount: 100 });
    assert(r.status === 404, 'unknown group: 404');
    r = await call('POST', `/${A}/${R}/bills`, { description: 'Gone', amount: 100 });
    assert(r.status === 409, 'the bot left that room: 409');

    // --- Remind ---
    pushes = [];
    r = await call('POST', `/${A}/bills/${dinnerId}/remind`);
    const rm = pushes[0] && pushes[0].messages[0];
    const rmIds = rm && rm.type === 'textV2' ? Object.values(rm.substitution).map((x) => x.mentionee.userId).sort() : [];
    assert(r.status === 200 && r.body.sent === 2 && pushes.length === 1 && pushes[0].to === G && rmIds.join() === [B, C].sort().join() && /still owe/.test(rm.text), `host reminds: one textV2 tagging Bo and Cee (got ${r.status} ${JSON.stringify(r.body)})`);
    pushes = [];
    r = await call('POST', `/${A}/bills/${dinnerId}/remind`);
    assert(r.status === 429 && r.body.code === 'remind_throttled' && pushes.length === 0, `a second remind within 6 h is refused (got ${r.status})`);
    r = await call('POST', `/${B}/bills/${dinnerId}/remind`);
    assert(r.status === 403 && pushes.length === 0, `a non-host member can't remind: 403 (got ${r.status})`);
    r = await call('POST', `/${outsider}/bills/${dinnerId}/remind`);
    assert(r.status === 404, 'someone outside the group: 404');
    r = await call('POST', `/${A}/bills/${seed.bills.rice}/remind`);
    assert(r.status === 200 && r.body.sent === 1, 'the seeded rice bill: only Cee still owes');

    // --- Migration 031 columns: the remind limit survives a restart ---
    const { data: col, error: colErr } = await db.from('group_expenses').select('last_reminded_at').eq('id', dinnerId).maybeSingle();
    if (!colErr) {
      assert(col && col.last_reminded_at, 'last_reminded_at is stored (migration 031)');
      ledger._reminded.clear(); // as after a restart
      r = await call('POST', `/${A}/bills/${dinnerId}/remind`);
      assert(r.status === 429, `with 031, the 6 h limit holds after the in-memory record is gone (got ${r.status})`);
    } else {
      console.log('(migration 031 not applied: skipping the column checks)');
    }

    // --- Without migration 031: degrade (simulated) ---
    const supabase = require(`${BACKEND}/config/supabase.js`);
    const realFrom = supabase.from.bind(supabase);
    const missing = (col) => ({ data: null, error: { code: 'PGRST204', message: `Could not find the '${col}' column of 'group_expenses' in the schema cache` } });
    const fakeChain = (result) => {
      const p = Promise.resolve(result);
      const chain = new Proxy(() => {}, { get: (_, k) => (k === 'then' ? p.then.bind(p) : () => chain) });
      return chain;
    };
    supabase.from = (table) => {
      const q = realFrom(table);
      if (table !== 'group_expenses') return q;
      return new Proxy(q, {
        get(target, k) {
          if (k === 'insert') return (row, ...rest) => (row && row.due_date ? fakeChain(missing('due_date')) : target.insert(row, ...rest));
          if (k === 'select') return (cols, ...rest) => (/last_reminded_at|due_date/.test(cols || '') ? fakeChain(missing(cols)) : target.select(cols, ...rest));
          if (k === 'update') return (row, ...rest) => (row && row.last_reminded_at ? fakeChain(missing('last_reminded_at')) : target.update(row, ...rest));
          const v = target[k];
          return typeof v === 'function' ? v.bind(target) : v;
        },
      });
    };
    const origErr = console.error;
    const logged = [];
    console.error = (...a) => { logged.push(a.join(' ')); };
    try {
      r = await call('POST', `/${A}/${G}/bills`, { description: 'Lunch', amount: 300, due_date: '2099-02-01' });
      assert(r.status === 201 && r.body.bill.due_date === null, `without 031: the bill is saved, due date dropped (got ${r.status} ${JSON.stringify(r.body && r.body.bill && r.body.bill.due_date)})`);
      const lunchId = r.body.bill && r.body.bill.id;
      r = await call('POST', `/${A}/bills/${lunchId}/remind`);
      assert(r.status === 200 && r.body.sent === 2, `without 031: remind works (got ${r.status})`);
      r = await call('POST', `/${A}/bills/${lunchId}/remind`);
      assert(r.status === 429, 'without 031: the 6 h limit is kept in memory');
      assert(logged.length === 0, `without 031: no errors logged (got ${JSON.stringify(logged)})`);
    } finally {
      supabase.from = realFrom;
      console.error = origErr;
    }
  } finally {
    server.close();
  }
  await cleanup();
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e); failures += 1; console.log('FAIL: crashed'); await cleanup(); process.exit(1); });
