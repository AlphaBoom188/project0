// Pure: services/reminderMath.js (times, repeats, follow-ups, actions).
const { BACKEND } = require('../lib');
const m = require(`${BACKEND}/services/reminderMath.js`);

let failures = 0;
function assert(cond, label) {
  console.log(`${cond ? 'PASS' : 'FAIL'}: ${label}`);
  if (!cond) failures += 1;
}
// Bangkok wall clock -> ISO
const bkk = (y, mo, d, h = 0, mi = 0) => m.fromLocal(y, mo - 1, d, h, mi).toISOString();
const NOW = new Date(bkk(2026, 11, 20, 11, 41)); // Fri 20 Nov 2026 11:41 Bangkok

// --- resolveRemindAt ---
assert(m.resolveRemindAt({ date: '2026-11-21', time: '09:00' }, NOW).toISOString() === bkk(2026, 11, 21, 9), 'date + time');
assert(m.resolveRemindAt({ date: '2026-11-25' }, NOW).toISOString() === bkk(2026, 11, 25, 9), 'date alone -> 09:00');
assert(m.resolveRemindAt({ time: '18:00' }, NOW).toISOString() === bkk(2026, 11, 20, 18), 'time later today -> today');
assert(m.resolveRemindAt({ time: '9:00' }, NOW).toISOString() === bkk(2026, 11, 21, 9), 'time already passed -> tomorrow');
assert(m.resolveRemindAt({}, NOW) === null && m.resolveRemindAt({ time: '25:00' }, NOW) === null && m.resolveRemindAt({ date: '21/11' }, NOW) === null, 'nothing or junk -> null (no-time to-do)');
// Bangkok vs UTC: 06:30 Bangkok on the 21st is the 20th in UTC
assert(m.resolveRemindAt({ date: '2026-11-21', time: '06:30' }, NOW).toISOString() === '2026-11-20T23:30:00.000Z', 'Bangkok wall clock, not UTC');

// --- nextOccurrence ---
const anchor = bkk(2026, 11, 20, 9); // Fri 09:00
assert(m.nextOccurrence(anchor, 'daily', NOW).toISOString() === bkk(2026, 11, 21, 9), 'daily: tomorrow 09:00');
assert(m.nextOccurrence(anchor, 'daily', new Date(bkk(2026, 11, 20, 8))).toISOString() === anchor, 'before the anchor -> the anchor');
assert(m.nextOccurrence(anchor, 'weekdays', NOW).toISOString() === bkk(2026, 11, 23, 9), 'weekdays: Friday -> Monday');
assert(m.nextOccurrence(anchor, 'weekly', NOW).toISOString() === bkk(2026, 11, 27, 9), 'weekly: next Friday');
assert(m.nextOccurrence(anchor, 'monthly', NOW).toISOString() === bkk(2026, 12, 20, 9), 'monthly: same day next month');
const jan31 = bkk(2027, 1, 31, 8);
const feb = m.nextOccurrence(jan31, 'monthly', new Date(jan31));
assert(feb.toISOString() === bkk(2027, 2, 28, 8), 'monthly 31st -> 28 Feb');
assert(m.nextOccurrence(jan31, 'monthly', feb).toISOString() === bkk(2027, 3, 31, 8), '... then back to 31 Mar (no drift)');
assert(m.nextOccurrence(bkk(2026, 12, 15, 9), 'monthly', new Date(bkk(2026, 12, 20))).toISOString() === bkk(2027, 1, 15, 9), 'monthly across the year end');
assert(m.nextOccurrence(anchor, 'none', NOW) === null, 'one-off has no next occurrence');

// --- occurrencesBetween ---
const daily = { remind_at: bkk(2026, 11, 21, 9), anchor_at: anchor, repeat: 'daily' };
const occ = m.occurrencesBetween(daily, bkk(2026, 11, 16), bkk(2026, 11, 23));
assert(occ.length === 3 && occ[0].toISOString() === anchor, `daily from Fri: Fri, Sat, Sun in that week (got ${occ.length})`);
assert(m.occurrencesBetween({ remind_at: anchor, repeat: 'none' }, bkk(2026, 11, 20), bkk(2026, 11, 21)).length === 1
  && m.occurrencesBetween({ remind_at: anchor, repeat: 'none' }, bkk(2026, 11, 21), bkk(2026, 11, 22)).length === 0
  && m.occurrencesBetween({ remind_at: null, repeat: 'none' }, bkk(2026, 11, 1), bkk(2026, 12, 1)).length === 0, 'one-off: only its own day; no-time: none');

// --- initialSchedule ---
const s1 = m.initialSchedule({ remindAt: bkk(2026, 11, 21, 9) }, NOW);
assert(s1.next_fire_at === bkk(2026, 11, 21, 9) && s1.anchor_at === null && s1.fire_count === 0, 'one-off schedules its own time');
assert(m.initialSchedule({ remindAt: bkk(2026, 11, 20, 9) }, NOW).error === 'That time has already passed', 'one-off in the past -> error');
const s2 = m.initialSchedule({ remindAt: anchor, repeat: 'daily' }, NOW);
assert(s2.anchor_at === anchor && s2.remind_at === bkk(2026, 11, 21, 9), 'repeating from a past anchor -> next occurrence');
assert(m.initialSchedule({ remindAt: null }, NOW).next_fire_at === null && m.initialSchedule({ remindAt: null, repeat: 'daily' }, NOW).error, 'to-do: no push; repeating needs a time');

// --- Firing: normal, important, must ---
const at9 = bkk(2026, 11, 20, 9);
const T = (h, mi) => new Date(bkk(2026, 11, 20, h, mi));
const normal = { remind_at: at9, importance: 0, repeat: 'none', fire_count: 0 };
assert(m.pushKind(normal, T(9, 0)) === 'first', 'first push');
const n1 = m.afterFire(normal, T(9, 0));
assert(n1.next_fire_at === null && n1.fire_count === 1, 'normal: one push, then quiet');
const imp = { remind_at: at9, importance: 1, repeat: 'none', fire_count: 0 };
const i1 = m.afterFire(imp, T(9, 0));
assert(i1.next_fire_at === bkk(2026, 11, 20, 9, 30), 'important: follow-up at 09:30');
const i2 = m.afterFire({ ...imp, ...i1 }, T(9, 30));
assert(i2.next_fire_at === bkk(2026, 11, 20, 10, 30), '... then 10:30');
assert(m.pushKind({ ...imp, ...i1 }, T(9, 30)) === 'followup' && m.pushKind({ ...imp, ...i2 }, T(10, 30)) === 'last', 'kinds: followup, then last');
assert(m.afterFire({ ...imp, ...i2 }, T(10, 30)).next_fire_at === null, '... then quiet (3 pushes in all)');
const must = { remind_at: at9, importance: 2, repeat: 'none', fire_count: 0 };
let r = { ...must };
const times = [];
for (let k = 0; k < 6 && (k === 0 || r.next_fire_at); k += 1) {
  const at = k === 0 ? new Date(at9) : new Date(r.next_fire_at);
  times.push(at.toISOString().slice(11, 16));
  r = { ...r, ...m.afterFire(r, at) };
}
assert(times.join(',') === '02:00,02:15,02:45,03:30,05:00', `must-not-miss: 5 pushes 09:00..12:00 (got ${times})`);
// A late job run skips follow-ups already in the past
assert(m.afterFire(imp, T(10, 0)).next_fire_at === bkk(2026, 11, 20, 10, 30), 'late run: skips the 09:30 follow-up');
// Repeating + normal: moves straight to tomorrow
const rep = { remind_at: at9, anchor_at: at9, importance: 0, repeat: 'daily', fire_count: 0 };
const rp = m.afterFire(rep, T(9, 0));
assert(rp.remind_at === bkk(2026, 11, 21, 9) && rp.next_fire_at === rp.remind_at && rp.fire_count === 0, 'repeating: next occurrence after the push');

// --- Actions ---
const fired = { ...imp, ...i1, status: 'open' };
const done = m.applyAction(fired, 'done', T(9, 10));
assert(done.status === 'done' && done.next_fire_at === null && done.done_at, 'done: closes a one-off');
const snz = m.applyAction(fired, 'snooze', T(9, 10));
assert(snz.next_fire_at === bkk(2026, 11, 20, 9, 25), 'snooze: 15 minutes from now');
assert(m.afterFire({ ...fired, ...snz }, T(9, 25)).next_fire_at === bkk(2026, 11, 20, 9, 30), 'after a snooze the follow-ups continue');
assert(m.applyAction(fired, 'snooze', T(9, 10), { minutes: 2 }).error, 'snooze bounds');
assert(m.applyAction(fired, 'stop', T(9, 10)).next_fire_at === null && m.applyAction(fired, 'stop', T(9, 10)).status === undefined, 'stop: quiet but still open');
const repDone = m.applyAction({ ...rep, status: 'open' }, 'done', T(8, 0));
assert(repDone.remind_at === bkk(2026, 11, 21, 9) && repDone.status === undefined, 'done early on a repeating reminder skips this occurrence');
const reopened = m.applyAction({ remind_at: bkk(2026, 11, 21, 9), status: 'done' }, 'reopen', NOW);
assert(reopened.status === 'open' && reopened.next_fire_at === bkk(2026, 11, 21, 9), 'reopen re-arms a future time');
assert(m.applyAction({ status: 'open' }, 'nope', NOW).error === 'Unknown action', 'unknown action');

// --- Formatting + input ---
assert(m.formatWhen(bkk(2026, 11, 20, 18), NOW) === 'Today 18:00' && m.formatWhen(bkk(2026, 11, 21, 9, 5), NOW) === 'Tomorrow 09:05'
  && m.formatWhen(bkk(2026, 11, 27, 9), NOW) === 'Fri 27 Nov 09:00' && m.formatWhen(bkk(2027, 1, 4, 9), NOW) === 'Mon 4 Jan 2027 09:00'
  && m.formatWhen(null, NOW) === 'No time', 'formatWhen');
assert(m.normalizeInput({ title: '  ' }).error === 'Title is required' && m.normalizeInput({ title: 'x', importance: 3 }).error
  && m.normalizeInput({ title: 'x', category: 'fun' }).error && m.normalizeInput({ title: 'x', repeat: 'yearly' }).error
  && m.normalizeInput({ title: 'x', remind_at: 'soon' }).error, 'input validation');
const ok = m.normalizeInput({ title: ' Pay rent ', importance: '1', category: 'finance', remind_at: bkk(2026, 12, 1, 9), details: ' ' });
assert(ok.value.title === 'Pay rent' && ok.value.importance === 1 && ok.value.details === null, 'input normalized');
assert(Object.keys(m.normalizeInput({ importance: 2 }, { partial: true }).value).join() === 'importance', 'partial update');

// --- Round 2: kinds, alerts (migration 039) ---
assert(m.kindOf({ remind_at: at9 }) === 'reminder' && m.kindOf({ remind_at: null }) === 'todo' && m.kindOf({ kind: 'reminder', remind_at: null }) === 'todo'
  && m.kindOf({ kind: 'event', remind_at: at9 }) === 'event' && m.kindOf({ kind: 'todo', remind_at: at9 }) === 'todo' && m.kindOf({ kind: 'bill', remind_at: at9 }) === 'bill', 'kindOf: old rows derive from the time; no-time reminder is a to-do');
const ev10 = m.initialSchedule({ remindAt: bkk(2026, 11, 21, 15), kind: 'event', alertMinutes: 10 }, NOW);
assert(ev10.next_fire_at === bkk(2026, 11, 21, 14, 50) && ev10.remind_at === bkk(2026, 11, 21, 15), 'event: alert at start - 10 min');
assert(m.initialSchedule({ remindAt: bkk(2026, 11, 21, 15), kind: 'event' }, NOW).next_fire_at === null && m.initialSchedule({ remindAt: bkk(2026, 11, 21, 15), kind: 'event', alertMinutes: null }, NOW).next_fire_at === null, 'event: no alert, no push');
const evSoon = m.initialSchedule({ remindAt: bkk(2026, 11, 20, 11, 50), kind: 'event', alertMinutes: 30 }, NOW);
assert(evSoon.next_fire_at === new Date(NOW.getTime() + 60000).toISOString(), 'event: alert time passed but not the start -> next minute');
const evPast = m.initialSchedule({ remindAt: bkk(2026, 11, 20, 9), kind: 'event', alertMinutes: 10 }, NOW);
assert(!evPast.error && evPast.next_fire_at === null && evPast.remind_at === bkk(2026, 11, 20, 9), 'event in the past: saved, no push, no "time has passed" error');
const todoDated = m.initialSchedule({ remindAt: bkk(2026, 11, 19, 9), kind: 'todo' }, NOW);
assert(!todoDated.error && todoDated.next_fire_at === null, 'dated to-do (even past): never pushes, no error');
assert(m.initialSchedule({ remindAt: bkk(2026, 11, 20, 9), kind: 'bill' }, NOW).error === 'That time has already passed', 'bill in the past still errors');
const evRep = { kind: 'event', repeat: 'daily', anchor_at: bkk(2026, 11, 20, 15), remind_at: bkk(2026, 11, 20, 15), alert_minutes: 10 };
const evNext = m.finishOccurrence(evRep, new Date(bkk(2026, 11, 20, 14, 50)));
assert(evNext.remind_at === bkk(2026, 11, 21, 15) && evNext.next_fire_at === bkk(2026, 11, 21, 14, 50), 'repeating event: next alert is the next occurrence - 10 min');
const allDay = m.initialSchedule({ remindAt: bkk(2026, 11, 22, 0), kind: 'event', alertMinutes: -540 }, NOW);
assert(allDay.next_fire_at === bkk(2026, 11, 22, 9), 'all-day item: -540 -> 09:00 that day');
const billS = m.initialSchedule({ remindAt: bkk(2026, 11, 25, 9), kind: 'bill' }, NOW);
assert(billS.next_fire_at === bkk(2026, 11, 25, 9) && m.initialSchedule({ remindAt: bkk(2026, 11, 25, 9), kind: 'reminder', alertMinutes: 60 }, NOW).next_fire_at === bkk(2026, 11, 25, 8), 'bill and reminder: default 0, or alert_minutes before');
const impAlert = { kind: 'reminder', remind_at: at9, alert_minutes: 60, importance: 1, repeat: 'none', fire_count: 1 };
assert(m.nextFollowup(impAlert, T(8, 0)).toISOString() === bkk(2026, 11, 20, 8, 30), 'follow-ups count from the alert time (08:00 + 30)');
assert(m.nextFollowup({ kind: 'event', remind_at: at9, alert_minutes: null, importance: 1 }, T(8, 0)) === null && m.nextFollowup({ kind: 'todo', remind_at: at9, importance: 2 }, T(8, 0)) === null, 'no follow-ups for events without alert or to-dos');
assert(m.alertAt({ kind: 'todo', remind_at: at9 }, at9) === null && m.alertAt({ kind: 'note', remind_at: at9 }, at9) === null, 'to-dos and notes never push');
assert(m.applyAction({ kind: 'event', remind_at: at9, status: 'open', repeat: 'none' }, 'done', NOW).status === undefined, 'events are never ticked done');
const reo = m.applyAction({ kind: 'reminder', remind_at: bkk(2026, 11, 21, 9), alert_minutes: 15, status: 'done' }, 'reopen', NOW);
assert(reo.next_fire_at === bkk(2026, 11, 21, 8, 45), 'reopen re-arms at the alert time');
assert(m.normalizeInput({ title: 'x', kind: 'note' }).error.includes('/notes') && m.normalizeInput({ title: 'x', kind: 'party' }).error
  && m.normalizeInput({ title: 'x', alert_minutes: 99999 }).error && m.normalizeInput({ title: 'x', alert_minutes: 1.5 }).error && m.normalizeInput({ title: 'x', list_name: ' ' }).error
  && m.normalizeInput({ title: 'x', list_name: 'a'.repeat(41) }).error && m.normalizeInput({ title: 'x', all_day: 'yes' }).error && m.normalizeInput({ title: 'x', end_at: 'later' }).error
  && m.normalizeInput({ title: 'x', remind_at: bkk(2026, 12, 2, 9), end_at: bkk(2026, 12, 2, 8) }).error && m.normalizeInput({ title: 'x', kind: 'bill' }).error, 'new-field validation');
const nv = m.normalizeInput({ title: 'x', kind: 'event', list_name: ' Work ', alert_minutes: '-540', all_day: true, end_at: bkk(2026, 12, 3) }).value;
assert(nv.kind === 'event' && nv.list_name === 'Work' && nv.alert_minutes === -540 && nv.all_day === true && m.normalizeInput({ title: 'x', alert_minutes: null }).value.alert_minutes === null, 'new fields normalized');

// --- end_at moves with remind_at (reminders_end_check: end_at >= remind_at) ---
const DAYMS = 86400000;
const billRow = (imp) => ({ kind: 'bill', repeat: 'monthly', all_day: true, importance: imp, alert_minutes: -540, status: 'open', fire_count: 0,
  remind_at: bkk(2026, 11, 15), anchor_at: bkk(2026, 11, 15), end_at: new Date(new Date(bkk(2026, 11, 15)).getTime() + DAYMS).toISOString() });
const endOk = (row) => row.end_at && new Date(row.end_at) >= new Date(row.remind_at) && new Date(row.end_at) - new Date(row.remind_at) === DAYMS;
{
  let row = billRow(2); // Urgent: follow-ups +15/+45/+90/+180
  let now = new Date(new Date(row.remind_at).getTime() + 9 * 3600000);
  let guard = 0, ok = true;
  while (row.remind_at === billRow(2).remind_at && guard++ < 10) {
    row = { ...row, ...m.afterFire(row, now) };
    ok = ok && (!row.end_at || new Date(row.end_at) >= new Date(row.remind_at));
    now = new Date(row.next_fire_at ? new Date(row.next_fire_at).getTime() : now.getTime() + 60000);
  }
  assert(ok && row.remind_at === bkk(2026, 12, 15) && endOk(row), 'bill reminder: afterFire through the follow-up chain moves end_at with remind_at, keeps a 1-day length');
  const done = { ...row, ...m.applyAction(row, 'done', now) };
  assert(endOk(done) && done.remind_at === bkk(2027, 1, 15), 'Done on a repeating all-day item keeps end_at >= remind_at');
  const stop = { ...row, ...m.applyAction(row, 'stop', now) };
  assert(endOk(stop), 'Stop on a repeating all-day item keeps end_at >= remind_at');
  const ev = { kind: 'event', repeat: 'weekly', remind_at: bkk(2026, 11, 20, 9), anchor_at: bkk(2026, 11, 20, 9), end_at: bkk(2026, 11, 20, 10), alert_minutes: 15, importance: 0, fire_count: 1 };
  const ev2 = { ...ev, ...m.afterFire(ev, new Date(bkk(2026, 11, 20, 9))) };
  assert(ev2.remind_at === bkk(2026, 11, 27, 9) && ev2.end_at === bkk(2026, 11, 27, 10), 'repeating timed event: end_at moves with the next occurrence');
  assert(!('end_at' in m.finishOccurrence({ repeat: 'daily', remind_at: bkk(2026, 11, 20, 9), anchor_at: bkk(2026, 11, 20, 9) }, NOW)), 'no end_at: nothing to shift');
}

process.exit(failures ? 1 : 0);
