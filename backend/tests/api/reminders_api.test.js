// Reminders, notes and calendar status over REST (migration 020):
// /api/reminders/:u (+ /:id, /:id/done|snooze|stop|reopen), /api/notes/:u,
// /api/calendar/:u/status|events, plus the minute dispatch job run in-process
// (scoped to this test's reminders) with LINE pushes stubbed.
const { BASE, BACKEND } = require('../lib');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const call = (method, p, body) => fetch(`${BASE}/api${p}`, {
  method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

// The dispatch job pushes through lineMessagingClient: record instead.
const pushes = [];
const p = require.resolve(`${BACKEND}/services/lineMessagingClient.js`);
require.cache[p] = { id: p, filename: p, loaded: true, exports: { async pushMessages(to, messages) { pushes.push({ to, messages }); } } };
const { dispatchDueReminders } = require(`${BACKEND}/jobs/reminderDispatch.js`);
const { fromLocal } = require(`${BACKEND}/services/reminderMath.js`);

const U = `test_rem_${crypto.randomBytes(4).toString('hex')}`;
const OTHER = `test_rem_other_${crypto.randomBytes(4).toString('hex')}`;
const inMin = (n) => new Date(Date.now() + n * 60000).toISOString();

(async () => {
  for (const id of [U, OTHER]) await db.from('users').insert({ line_user_id: id, display_name: 'Rem Test', reply_language: 'th' }); // Thai card checks (new users default to English)
  try {
    // --- Create ---
    let r = await call('POST', `/reminders/${U}`, { title: 'Call the bank', remind_at: inMin(60), importance: 1, category: 'finance', details: 'Ask about the fee' });
    assert(r.status === 201 && r.body.reminder.title === 'Call the bank' && new Date(r.body.reminder.next_fire_at).getTime() === new Date(r.body.reminder.remind_at).getTime(), `create a timed reminder (got ${r.status} ${JSON.stringify(r.body).slice(0, 120)})`);
    const bank = r.body.reminder;
    r = await call('POST', `/reminders/${U}`, { title: 'Buy milk' });
    assert(r.status === 201 && r.body.reminder.remind_at === null && r.body.reminder.next_fire_at === null, 'a to-do with no time');
    const milk = r.body.reminder;
    const nine = fromLocal(2026, 10, 2, 9, 0).toISOString(); // Mon 2 Nov 2026 09:00 Bangkok, in the past
    r = await call('POST', `/reminders/${U}`, { title: 'Stand-up', remind_at: nine, repeat: 'weekdays', category: 'work' });
    const standup = r.body.reminder;
    assert(r.status === 201 && new Date(standup.anchor_at).toISOString() === nine && new Date(standup.remind_at) > new Date(), 'repeating from a past start -> next weekday occurrence');
    for (const [body, label] of [
      [{}, 'Title is required'], [{ title: 'x', remind_at: inMin(-10) }, 'That time has already passed'],
      [{ title: 'x', importance: 5 }, 'Importance'], [{ title: 'x', repeat: 'daily' }, 'repeating reminder needs'],
    ]) {
      const res = await call('POST', `/reminders/${U}`, body);
      assert(res.status === 400 && res.body.error.includes(label), `400: ${label}`);
    }

    // --- List with occurrences ---
    const from = new Date(Date.now() - 86400000).toISOString();
    const to = new Date(Date.now() + 8 * 86400000).toISOString();
    r = await call('GET', `/reminders/${U}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    assert(r.status === 200 && r.body.reminders.length === 3, `list: 3 open (got ${r.body.reminders && r.body.reminders.length})`);
    const standupOcc = r.body.occurrences.filter((o) => o.reminder_id === standup.id);
    assert(standupOcc.length >= 5 && standupOcc.length <= 7, `weekday stand-up expands to 5-7 occurrences over ~9 days (got ${standupOcc.length})`);
    assert(r.body.occurrences.filter((o) => o.reminder_id === bank.id).length === 1 && !r.body.occurrences.some((o) => o.reminder_id === milk.id), 'one-off once; to-do none');
    assert((await call('GET', `/reminders/${U}?from=x&to=y`)).status === 400 && (await call('GET', `/reminders/${U}?from=${from}&to=${new Date(Date.now() + 95 * 86400000).toISOString()}`)).status === 400, 'bad or too-wide window -> 400');
    assert((await call('GET', `/reminders/${OTHER}`)).body.reminders.length === 0, "another user doesn't see them");

    // --- Edit ---
    r = await call('PUT', `/reminders/${U}/${milk.id}`, { title: 'Buy milk and eggs', remind_at: inMin(30) });
    assert(r.status === 200 && r.body.reminder.title === 'Buy milk and eggs' && new Date(r.body.reminder.next_fire_at).getTime() === new Date(r.body.reminder.remind_at).getTime(), 'edit: give the to-do a time');
    assert((await call('PUT', `/reminders/${OTHER}/${milk.id}`, { title: 'hijack' })).status === 404, "someone else's reminder -> 404");
    assert((await call('PUT', `/reminders/${U}/not-a-uuid`, { title: 'x' })).status === 400, 'malformed id -> 400');
    assert((await call('PUT', `/reminders/${U}/${milk.id}`, { title: '' })).status === 400, 'empty title -> 400');

    // --- Actions ---
    r = await call('POST', `/reminders/${U}/${bank.id}/snooze`, { minutes: 30 });
    assert(r.status === 200 && Math.abs(new Date(r.body.reminder.next_fire_at) - Date.now() - 30 * 60000) < 60000, 'snooze 30 minutes');
    r = await call('POST', `/reminders/${U}/${bank.id}/done`);
    assert(r.status === 200 && r.body.reminder.status === 'done' && r.body.reminder.next_fire_at === null, 'done');
    r = await call('POST', `/reminders/${U}/${bank.id}/reopen`);
    assert(r.status === 200 && r.body.reminder.status === 'open' && new Date(r.body.reminder.next_fire_at).getTime() === new Date(bank.remind_at).getTime(), 'reopen re-arms it');
    const before = standup.remind_at;
    r = await call('POST', `/reminders/${U}/${standup.id}/done`);
    assert(r.status === 200 && r.body.reminder.status === 'open' && new Date(r.body.reminder.remind_at) > new Date(before), 'done on a repeating reminder moves to the next occurrence');
    assert((await call('POST', `/reminders/${U}/${bank.id}/explode`)).status === 404, 'unknown action -> 404');

    // --- Dispatch job ---
    await db.from('reminders').update({ next_fire_at: inMin(-1), remind_at: inMin(-1), fire_count: 0 }).eq('id', bank.id);
    let out = await dispatchDueReminders({ lineUserId: U });
    assert(out.sent === 1 && pushes.length === 1 && pushes[0].to === U, `due reminder pushed once (got ${JSON.stringify(out)})`);
    const msg = pushes[0].messages[0];
    assert(msg.type === 'flex' && msg.altText === 'เตือน: Call the bank' && JSON.stringify(msg).includes('Ask about the fee') && msg.quickReply.items.map((i) => i.action.label).join('|') === 'เสร็จแล้ว|เลื่อน 15 นาที|ไม่ต้องเตือนแล้ว', `the reminder card (title, details) with Done/Snooze/Stop quick replies, Thai by default (got ${msg.altText})`);
    let row = (await db.from('reminders').select('fire_count, next_fire_at, remind_at').eq('id', bank.id).single()).data;
    assert(row.fire_count === 1 && Math.abs(new Date(row.next_fire_at) - new Date(row.remind_at) - 30 * 60000) < 1000, 'important: next push is the +30 min follow-up');
    out = await dispatchDueReminders({ lineUserId: U });
    assert(out.sent === 0 && pushes.length === 1, 'nothing more until the follow-up is due');
    // Two processes racing for the same row: only one push
    await db.from('reminders').update({ next_fire_at: inMin(-1) }).eq('id', bank.id);
    const [a, b] = await Promise.all([dispatchDueReminders({ lineUserId: U }), dispatchDueReminders({ lineUserId: U })]);
    assert(a.sent + b.sent === 1 && pushes.length === 2 && /(next reminder at|จะเตือนอีกครั้งตอน) \d{2}:\d{2}/.test(pushes[1].messages[0].text), `two runs at once push once (got ${a.sent}+${b.sent}), as a follow-up that says when the next one comes`);

    // --- Round 2: events, lists, alerts (migration 039) ---
    const evStart = inMin(24 * 60 + 120);
    const evEnd = new Date(new Date(evStart).getTime() + 3600000).toISOString();
    r = await call('POST', `/reminders/${U}`, { title: 'Team offsite', kind: 'event', remind_at: evStart, end_at: evEnd, alert_minutes: 10, list_name: ' Work ', importance: 2 });
    const ev = r.body.reminder;
    assert(r.status === 201 && ev.kind === 'event' && ev.list_name === 'Work' && ev.alert_minutes === 10 && ev.all_day === false && new Date(ev.end_at).toISOString() === evEnd
      && ev.importance === 0 && new Date(ev.next_fire_at).getTime() === new Date(evStart).getTime() - 600000, `event: kind, trimmed list, alert start-10, importance forced 0 (got ${r.status} ${JSON.stringify(r.body).slice(0, 150)})`);
    r = await call('POST', `/reminders/${U}`, { title: 'Plain reminder', remind_at: inMin(300) });
    assert(r.body.reminder.kind === 'reminder' && r.body.reminder.list_name === 'Personal' && r.body.reminder.alert_minutes === null, 'defaults: kind reminder, list Personal, alert null');
    const plain = r.body.reminder;
    r = await call('POST', `/reminders/${U}`, { title: 'Someday', kind: 'reminder' });
    assert(r.status === 201 && r.body.reminder.kind === 'todo' && r.body.reminder.next_fire_at === null, 'a reminder with no time is stored as a to-do');
    r = await call('POST', `/reminders/${U}`, { title: 'Pay later', kind: 'todo', remind_at: inMin(-3 * 24 * 60) });
    const datedTodo = r.body.reminder;
    assert(r.status === 201 && datedTodo.kind === 'todo' && datedTodo.next_fire_at === null, 'dated to-do (even in the past): saved, never pushes, no "time has passed"');
    r = await call('POST', `/reminders/${U}`, { title: 'Holiday', kind: 'event', all_day: true, remind_at: evStart, alert_minutes: -540 });
    const hol = r.body.reminder;
    const midnightMs = Math.floor((new Date(evStart).getTime() + 7 * 3600000) / 86400000) * 86400000 - 7 * 3600000;
    assert(r.status === 201 && hol.all_day === true && new Date(hol.remind_at).getTime() === midnightMs && new Date(hol.end_at).getTime() === midnightMs + 86400000 && new Date(hol.next_fire_at).getTime() === midnightMs + 9 * 3600000, 'all-day event: Bangkok midnight, end exclusive next day, alert -540 = 09:00');
    for (const [body, label] of [
      [{ title: 'x', kind: 'note' }, 'use /notes'], [{ title: 'x', kind: 'party' }, 'Kind must be'], [{ title: 'x', list_name: '   ' }, 'List name'],
      [{ title: 'x', list_name: 'L'.repeat(41) }, 'List name'], [{ title: 'x', alert_minutes: 50000 }, 'alert_minutes'], [{ title: 'x', kind: 'event' }, 'date and time'],
      [{ title: 'x', kind: 'event', remind_at: evStart, end_at: inMin(60) }, 'end'], [{ title: 'x', kind: 'bill', remind_at: evStart }, 'Bills are created from the bill sheet'], [{ title: 'x', recurring_id: '11111111-1111-4111-8111-111111111111' }, 'Bills are created from the bill sheet'],
    ]) {
      const res = await call('POST', `/reminders/${U}`, body);
      assert(res.status === 400 && res.body.error.includes(label), `400: ${label} (got ${res.status} ${res.body.error})`);
    }
    // A past event is kept but never overdue: listed only while it overlaps the window.
    r = await call('POST', `/reminders/${U}`, { title: 'Old meeting', kind: 'event', remind_at: inMin(-3 * 24 * 60), end_at: inMin(-3 * 24 * 60 + 60), alert_minutes: 0 });
    const oldEv = r.body.reminder;
    assert(r.status === 201 && oldEv.next_fire_at === null, 'past event: saved, no push');
    const w1 = `from=${encodeURIComponent(inMin(-60))}&to=${encodeURIComponent(inMin(7 * 24 * 60))}`;
    r = await call('GET', `/reminders/${U}?${w1}`);
    const ids = r.body.reminders.map((x) => x.id);
    assert(r.body.tasks_v2 === true && ids.includes(ev.id) && ids.includes(plain.id) && !ids.includes(oldEv.id), 'list: tasks_v2 true; future event listed, past event not');
    assert(Array.isArray(r.body.lists) && r.body.lists.includes('Work') && r.body.lists.includes('Personal'), `list names the user has used (got ${JSON.stringify(r.body.lists)})`);
    assert(r.body.occurrences.some((o) => o.reminder_id === ev.id), 'event occurrence present');
    r = await call('GET', `/reminders/${U}?from=${encodeURIComponent(inMin(-5 * 24 * 60))}&to=${encodeURIComponent(inMin(7 * 24 * 60))}`);
    assert(r.body.reminders.some((x) => x.id === oldEv.id), 'a window that reaches back includes the past event');
    r = await call('GET', `/reminders/${U}?from=${encodeURIComponent(inMin(-60))}&to=${encodeURIComponent(new Date(Date.now() + 92 * 86400000).toISOString())}`);
    assert(r.status === 200, '92-day window allowed (cap is 93)');
    assert((await call('GET', `/reminders/${U}?from=${encodeURIComponent(inMin(-60))}&to=${encodeURIComponent(new Date(Date.now() + 95 * 86400000).toISOString())}`)).status === 400, '95-day window -> 400');
    r = await call('POST', `/reminders/${U}/${ev.id}/done`);
    assert(r.status === 200 && r.body.reminder.status === 'open', 'events are never ticked done');
    r = await call('PUT', `/reminders/${U}/${ev.id}`, { alert_minutes: 60, list_name: 'Home', end_at: new Date(new Date(evStart).getTime() + 7200000).toISOString() });
    assert(r.status === 200 && r.body.reminder.list_name === 'Home' && r.body.reminder.alert_minutes === 60 && new Date(r.body.reminder.next_fire_at).getTime() === new Date(evStart).getTime() - 3600000, 'edit: list, alert and end; alert re-scheduled');
    assert((await call('PUT', `/reminders/${U}/${ev.id}`, { list_name: '' })).status === 400, 'edit: empty list name -> 400');
    // Event alert goes out through the dispatch job with the event copy and no Done button.
    await db.from('reminders').update({ next_fire_at: inMin(-1) }).eq('id', ev.id);
    const nPush = pushes.length;
    out = await dispatchDueReminders({ lineUserId: U });
    const evMsg = pushes[nPush] && pushes[nPush].messages[0];
    assert(out.sent === 1 && evMsg && evMsg.altText.startsWith('กำลังจะถึง: Team offsite') && !evMsg.quickReply.items.some((i) => i.action.label === 'เสร็จแล้ว'), `event alert pushed with the event copy, no Done (got ${evMsg && evMsg.altText})`);
    // 500-cap: 500 past events don't count toward it.
    const bulk = Array.from({ length: 500 }, (_, i) => ({ line_user_id: U, title: `past ${i}`, kind: 'event', remind_at: inMin(-10 * 24 * 60), end_at: inMin(-10 * 24 * 60 + 30), alert_minutes: null }));
    await db.from('reminders').insert(bulk);
    r = await call('POST', `/reminders/${U}`, { title: 'Still allowed', remind_at: inMin(500) });
    assert(r.status === 201, `500 past events do not count toward the open cap (got ${r.status} ${JSON.stringify(r.body).slice(0, 100)})`);
    await db.from('reminders').delete().eq('line_user_id', U).like('title', 'past %');
    await call('DELETE', `/reminders/${U}/${oldEv.id}`);

    // Before migration 039 (hasTasksV2 stubbed false): old columns, new types get 503.
    const store = require(`${BACKEND}/services/reminderStore.js`);
    const realV2 = store.hasTasksV2;
    store.hasTasksV2 = async () => false;
    try {
      let x = await store.createReminder(U, { title: 'Old path', remind_at: inMin(200), list_name: 'Ignored', kind: 'reminder' });
      assert(x.reminder && x.reminder.kind === undefined && x.reminder.list_name === undefined, 'pre-039: created with the old column list, list_name ignored');
      const rows = await store.listForUser(U, { fromISO: new Date(Date.now() - 3600000).toISOString(), toISO: new Date(Date.now() + 86400000).toISOString() });
      assert(rows.some((q) => q.id === x.reminder.id) && require(`${BACKEND}/services/reminderMath.js`).kindOf(x.reminder) === 'reminder', 'pre-039: list works, kindOf derives the type');
      for (const body of [{ title: 'e', kind: 'event', remind_at: inMin(60) }, { title: 'b', kind: 'bill', remind_at: inMin(60), recurring_id: '11111111-1111-4111-8111-111111111111' }, { title: 'a', remind_at: inMin(60), alert_minutes: 5 }, { title: 'ad', remind_at: inMin(60), all_day: true }, { title: 'en', remind_at: inMin(60), end_at: inMin(90) }]) {
        x = await store.createReminder(U, body);
        assert(x.status === 503 && x.code === 'migration_needed' && x.error === 'Events, lists and bills need a database update (migration 039).', `pre-039: ${body.kind || Object.keys(body)[2]} -> 503 migration_needed`);
      }
      const upd = await store.updateReminder(plain, { all_day: true });
      assert(upd.status === 503 && upd.code === 'migration_needed', 'pre-039: edit with a new field -> 503');
      await store.deleteReminder((await store.createReminder(U, { title: 'tmp', remind_at: inMin(90) })).reminder.id);
    } finally {
      store.hasTasksV2 = realV2;
    }
    assert((await store.hasTasksV2()) === true, 'hasTasksV2 is true after migration 039');

    // --- Delete ---
    assert((await call('DELETE', `/reminders/${U}/${milk.id}`)).status === 200, 'delete');
    assert((await call('DELETE', `/reminders/${U}/${milk.id}`)).status === 200, 'delete again: still fine');

    // --- Notes ---
    r = await call('POST', `/notes/${U}`, { body: '  Wi-Fi code at the office: ask Bo  ' });
    assert(r.status === 201 && r.body.note.body === 'Wi-Fi code at the office: ask Bo' && /^\d{4}-\d{2}-\d{2}$/.test(r.body.note.note_date) && r.body.note.pinned === false, 'create a note for today');
    const note = r.body.note;
    r = await call('POST', `/notes/${U}`, { body: 'Older note', note_date: '2026-01-15', pinned: true });
    assert(r.status === 201 && r.body.note.note_date === '2026-01-15', 'note on a chosen day');
    assert((await call('POST', `/notes/${U}`, { body: ' ' })).status === 400 && (await call('POST', `/notes/${U}`, { body: 'x', note_date: '15/01' })).status === 400, 'note validation');
    r = await call('GET', `/notes/${U}`);
    assert(r.status === 200 && r.body.notes.length === 2 && r.body.notes[0].pinned, 'list: pinned first');
    r = await call('GET', `/notes/${U}?from=2026-01-01&to=2026-01-31`);
    assert(r.body.notes.length === 1 && r.body.notes[0].body === 'Older note', 'list by date range');
    r = await call('PUT', `/notes/${U}/${note.id}`, { pinned: true, body: 'Wi-Fi: ask Bo' });
    assert(r.status === 200 && r.body.note.pinned && r.body.note.body === 'Wi-Fi: ask Bo', 'edit a note');
    assert((await call('PUT', `/notes/${OTHER}/${note.id}`, { body: 'x' })).status === 404, "someone else's note -> 404");
    await call('DELETE', `/notes/${OTHER}/${note.id}`);
    assert((await call('GET', `/notes/${U}`)).body.notes.length === 2, "another user's delete does nothing");
    assert((await call('DELETE', `/notes/${U}/${note.id}`)).status === 200 && (await call('GET', `/notes/${U}`)).body.notes.length === 1, 'delete a note');

    // --- Calendar (not connected) ---
    r = await call('GET', `/calendar/${U}/status`);
    assert(r.status === 200 && r.body.connected === false && r.body.email === null && typeof r.body.configured === 'boolean', 'calendar status: not connected');
    r = await call('GET', `/calendar/${U}/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    assert(r.status === 409 && r.body.code === 'calendar_not_connected', `events without a link -> 409 (got ${r.status})`);
    assert((await call('GET', `/calendar/${U}/events?from=x`)).status === 400, 'events: bad window -> 400');
    assert((await call('DELETE', `/calendar/${U}`)).status === 200, 'disconnect when not connected: fine');

    // --- Account deletion takes reminders and notes ---
    assert((await call('DELETE', `/users/${U}`, { confirm: 'DELETE' })).status === 200, 'delete the account');
    const left = await db.from('reminders').select('id').eq('line_user_id', U);
    const leftNotes = await db.from('notes').select('id').eq('line_user_id', U);
    assert(left.data.length === 0 && leftNotes.data.length === 0, 'reminders and notes went with it');
  } finally {
    for (const id of [U, OTHER]) await db.from('users').delete().eq('line_user_id', id);
  }
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); console.log('FAIL: crashed'); process.exit(1); });
