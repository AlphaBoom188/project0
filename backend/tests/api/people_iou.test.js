// People (IOUs outside group bills, migration 035): add, list with totals,
// remind (a real reminder), settle by slip or by hand, reopen, delete; only
// your own. Before 035: GET answers an empty list with migration_needed and
// writes answer 503 migration_needed.
const { BASE } = require('../lib');
const { createClient } = require('@supabase/supabase-js');

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const U = `test_iou_${Date.now().toString(36)}`;
const O = `test_iouo_${Date.now().toString(36)}`;
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const api = async (path, method = 'GET', body) => {
  const res = await fetch(`${BASE}/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

(async () => {
  try {
    for (const id of [U, O]) await api('/users', 'POST', { line_user_id: id, display_name: id });
    const hasTable = !(await db.from('ious').select('id').limit(1)).error;
    if (!hasTable) {
      const g = await api(`/ious/${U}`);
      assert(g.status === 200 && g.body.migration_needed === true && g.body.open.length === 0, 'before migration 035: GET is an empty list with migration_needed');
      const p = await api(`/ious/${U}`, 'POST', { person_name: 'Ann', direction: 'they_owe_me', amount: 450 });
      assert(p.status === 503 && p.body.code === 'migration_needed', `before migration 035: POST answers 503 migration_needed (got ${p.status})`);
      return;
    }
    const bad = await api(`/ious/${U}`, 'POST', { person_name: '', direction: 'they_owe_me', amount: 450 });
    assert(bad.status === 400, 'a name is required');
    assert((await api(`/ious/${U}`, 'POST', { person_name: 'Ann', direction: 'sideways', amount: 450 })).status === 400, 'direction is checked');
    assert((await api(`/ious/${U}`, 'POST', { person_name: 'Ann', direction: 'they_owe_me', amount: 0 })).status === 400, 'amount must be more than 0');

    const a = await api(`/ious/${U}`, 'POST', { person_name: 'Ann', direction: 'they_owe_me', amount: 450, note: 'Lunch' });
    assert(a.status === 201 && a.body.iou.person_name === 'Ann' && Number(a.body.iou.amount) === 450 && a.body.iou.status === 'open' && a.body.iou.source === 'app', 'Ann owes you ฿450 is added');
    const b = await api(`/ious/${U}`, 'POST', { person_name: 'Bo', direction: 'i_owe_them', amount: 120, remind: true });
    assert(b.status === 201 && b.body.iou.reminder_id, 'You owe Bo ฿120 with a reminder');
    const r = (await db.from('reminders').select('title, remind_at, category').eq('id', b.body.iou.reminder_id).single()).data;
    assert(r && /Pay Bo back ฿120/.test(r.title) && r.category === 'finance' && r.remind_at.endsWith('02:00:00+00:00'), `the reminder is real, at 09:00 (got ${JSON.stringify(r)})`);

    const list = await api(`/ious/${U}`);
    assert(list.body.open.length === 2 && list.body.owed_to_me === 450 && list.body.i_owe === 120, 'list with totals: owed to you ฿450, you owe ฿120');
    assert((await api(`/ious/${O}`)).body.open.length === 0, "another user doesn't see them");
    assert((await api(`/ious/${O}/${a.body.iou.id}/settle`, 'POST')).status === 404, "another user can't settle them");

    const rem = await api(`/ious/${U}/${a.body.iou.id}/remind`, 'POST', {});
    assert(rem.status === 200 && rem.body.iou.reminder_id, 'Remind me adds a reminder later');

    const png = await require('sharp')({ create: { width: 60, height: 60, channels: 3, background: '#0a0' } }).png().toBuffer();
    const s = await api(`/ious/${U}/${a.body.iou.id}/settle`, 'POST', { image_base64: png.toString('base64') });
    assert(s.status === 200 && s.body.iou.status === 'settled' && s.body.iou.settled_method === 'slip' && /^https?:\/\//.test(s.body.iou.slip_url || '') && s.body.iou.slip_path === undefined, 'settled by slip: signed slip URL, no storage path');
    const remState = (await db.from('reminders').select('status').eq('id', rem.body.iou.reminder_id).single()).data;
    assert(remState.status === 'done', 'settling closes its reminder');
    assert((await api(`/ious/${U}/${a.body.iou.id}/settle`, 'POST')).status === 409, 'settling twice: 409');
    const files = (await db.storage.from('payment-slips').list(U)).data || [];
    assert(files.some((f) => f.name.startsWith('iou-')), 'the slip is stored privately under the user');

    const re = await api(`/ious/${U}/${a.body.iou.id}/reopen`, 'POST');
    assert(re.status === 200 && re.body.iou.status === 'open' && !re.body.iou.slip_url, 'reopen (Undo) opens it again and drops the slip');
    assert(!((await db.storage.from('payment-slips').list(U)).data || []).some((f) => f.name.startsWith('iou-')), 'the slip file is removed');

    const m = await api(`/ious/${U}/${b.body.iou.id}/settle`, 'POST');
    assert(m.status === 200 && m.body.iou.settled_method === 'marked', 'settled by hand');
    const after = await api(`/ious/${U}`);
    assert(after.body.open.length === 1 && after.body.settled.length === 1 && after.body.i_owe === 0, 'settled ones leave the totals and show as recently settled');

    const up = await api(`/ious/${U}/${a.body.iou.id}`, 'PUT', { amount: 500 });
    assert(up.status === 200 && Number(up.body.iou.amount) === 500, 'edit the amount');
    assert((await api(`/ious/${U}/not-a-uuid`, 'PUT', { amount: 1 })).status === 400, 'a malformed id: 400');
    const del = await api(`/ious/${U}/${a.body.iou.id}`, 'DELETE');
    assert(del.status === 200 && (await api(`/ious/${U}`)).body.open.length === 0, 'delete');
    assert(!(await db.from('reminders').select('id').eq('id', rem.body.iou.reminder_id)).data.length, 'deleting removes its reminder');
  } catch (e) {
    assert(false, `threw: ${e.stack}`);
  } finally {
    for (const id of [U, O]) await require('../../services/accountErase').eraseAccount(id).catch(() => {});
  }
  process.exit(failures ? 1 : 0);
})();
