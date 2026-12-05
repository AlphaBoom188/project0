// Reminder and note storage (migration 020). Callers scope by line_user_id;
// group reminders are visible to their creator and the people they mention.
const supabase = require('../config/supabase');
const m = require('./reminderMath');

const OLD_COLUMNS = 'id, line_user_id, group_id, mention_ids, title, details, category, importance, repeat, remind_at, anchor_at, next_fire_at, fire_count, last_fired_at, status, done_at, created_at, updated_at';
const V2_COLUMNS = `${OLD_COLUMNS}, kind, end_at, all_day, alert_minutes, list_name, recurring_id`;
const MAX_OPEN_REMINDERS = 500; // each one can become LINE pushes (OA quota)
const V2_NEEDED = 'Events, lists and bills need a database update (migration 039).';

// Migration 039 (kind, end_at, all_day, alert_minutes, list_name, recurring_id):
// a yes is cached for good, a no for 60 s so applying the migration is noticed.
// Internal callers go through module.exports so tests can stub it.
let v2Yes = false;
let v2NoUntil = 0;
async function hasTasksV2() {
  if (v2Yes) return true;
  if (Date.now() < v2NoUntil) return false;
  const { error } = await supabase.from('reminders').select('kind').limit(1);
  if (!error) { v2Yes = true; return true; }
  if (error.code === '42703' || error.code === 'PGRST204' || /kind/.test(error.message || '')) { v2NoUntil = Date.now() + 60000; return false; }
  throw error;
}
const v2 = () => module.exports.hasTasksV2();
const columns = async () => ((await v2()) ? V2_COLUMNS : OLD_COLUMNS);
const migrationNeeded = () => ({ error: V2_NEEDED, code: 'migration_needed', status: 503 });
// Fields that only exist from 039 on.
const usesV2 = (value) => ['event', 'bill'].includes(value.kind) || ['end_at', 'all_day', 'alert_minutes', 'recurring_id'].some((k) => value[k] !== undefined);
const V2_ONLY = ['kind', 'end_at', 'all_day', 'alert_minutes', 'list_name', 'recurring_id'];
const BANGKOK_DAY = 24 * 3600000;
// All-day items start at Bangkok midnight and end (exclusive) the day after.
const bangkokMidnightOf = (iso) => { const t = new Date(iso).getTime(); return new Date(Math.floor((t + 7 * 3600000) / BANGKOK_DAY) * BANGKOK_DAY - 7 * 3600000); };

// Open items that count toward the cap: everything but events already over.
async function countOpen(lineUserId, useV2) {
  const base = () => supabase.from('reminders').select('id', { count: 'exact', head: true }).eq('line_user_id', lineUserId).eq('status', 'open');
  if (!useV2) { const { count, error } = await base(); if (error) throw error; return count; }
  const nowISO = new Date().toISOString();
  const [others, events] = await Promise.all([
    base().neq('kind', 'event'),
    base().eq('kind', 'event').or(`repeat.neq.none,end_at.gte.${nowISO},and(end_at.is.null,remind_at.gte.${nowISO})`),
  ]);
  if (others.error) throw others.error;
  if (events.error) throw events.error;
  return others.count + events.count;
}

// -> { reminder } | { error, status?, code? } (validation)
async function createReminder(lineUserId, body, { groupId = null, mentionIds = [], now = new Date() } = {}) {
  const { value, error } = m.normalizeInput(body);
  if (error) return { error };
  const useV2 = await v2();
  if (!useV2 && usesV2(value)) return migrationNeeded();
  if ((await countOpen(lineUserId, useV2)) >= MAX_OPEN_REMINDERS) return { error: `You have ${MAX_OPEN_REMINDERS} open reminders. Finish or delete some first.` };
  const repeat = value.repeat || 'none';
  let remindAt = value.remind_at || null;
  let endAt = value.end_at || null;
  const allDay = value.all_day === true;
  if (allDay && remindAt) {
    remindAt = bangkokMidnightOf(remindAt).toISOString();
    if (!endAt || new Date(endAt) <= new Date(remindAt)) endAt = new Date(new Date(remindAt).getTime() + BANGKOK_DAY).toISOString();
  }
  if (endAt && (!remindAt || new Date(endAt) < new Date(remindAt))) return { error: 'An end needs a start, and must not be before it' };
  // reminder with no time is a to-do
  const kind = (value.kind === 'reminder' || !value.kind) ? (remindAt ? 'reminder' : 'todo') : value.kind;
  if ((kind === 'event' || kind === 'bill') && !remindAt) return { error: 'Events and bills need a date and time' };
  const alertMinutes = value.alert_minutes === undefined ? null : value.alert_minutes;
  const sched = m.initialSchedule({ remindAt, repeat, kind, alertMinutes }, now);
  if (sched.error) return { error: sched.error };
  // A repeating item whose start already passed moves to its next occurrence: the end moves with it.
  if (endAt && remindAt && sched.remind_at && new Date(sched.remind_at) > new Date(remindAt)) endAt = new Date(new Date(endAt).getTime() + (new Date(sched.remind_at) - new Date(remindAt))).toISOString();
  const row = {
    line_user_id: lineUserId,
    group_id: groupId,
    mention_ids: mentionIds,
    title: value.title,
    details: value.details || null,
    category: value.category || null,
    importance: kind === 'event' ? 0 : (value.importance || 0),
    repeat,
    ...sched,
  };
  if (useV2) {
    Object.assign(row, { kind, end_at: endAt, all_day: allDay, alert_minutes: alertMinutes, list_name: value.list_name || m.LIST_DEFAULT });
    if (value.recurring_id) row.recurring_id = value.recurring_id;
  }
  const { data, error: dbError } = await supabase.from('reminders').insert(row).select(await columns()).single();
  if (dbError) throw dbError;
  return { reminder: data };
}

async function getReminder(id) {
  const { data, error } = await supabase.from('reminders').select(await columns()).eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

// Who may act on it (Done/Snooze/Stop): the creator, or in a group the
// people it mentions (everyone, when it mentions nobody).
function canAct(r, userId) {
  if (r.line_user_id === userId) return true;
  if (!r.group_id) return false;
  return !r.mention_ids.length || r.mention_ids.includes(userId);
}

// Open items plus ones done within the window, for the user's own and their
// group reminders. From 039 on, events are never ticked done and only the ones
// still going on (repeating, or ending at or after the window start) are listed.
async function listForUser(lineUserId, { fromISO, toISO }) {
  const who = `line_user_id.eq.${lineUserId},mention_ids.cs.{${lineUserId}}`;
  const useV2 = await v2();
  const cols = await columns();
  const open = supabase.from('reminders').select(cols).or(who).eq('status', 'open');
  const queries = [
    (useV2 ? open.neq('kind', 'event') : open).order('remind_at', { ascending: true, nullsFirst: false }).limit(500),
    supabase.from('reminders').select(cols).or(who).eq('status', 'done').gte('done_at', fromISO).lt('done_at', toISO).order('done_at', { ascending: false }).limit(200),
  ];
  if (useV2) {
    queries.push(supabase.from('reminders').select(cols).or(who).eq('status', 'open').eq('kind', 'event')
      .or(`repeat.neq.none,end_at.gte.${fromISO},and(end_at.is.null,remind_at.gte.${fromISO})`)
      .order('remind_at', { ascending: true }).limit(500));
  }
  const results = await Promise.all(queries);
  results.forEach((x) => { if (x.error) throw x.error; });
  return results.flatMap((x) => x.data);
}

// The list names this user has used (own rows), most used first.
async function listNames(lineUserId) {
  if (!(await v2())) return [];
  const { data, error } = await supabase.from('reminders').select('list_name').eq('line_user_id', lineUserId).limit(2000);
  if (error) throw error;
  const counts = new Map();
  data.forEach((r) => counts.set(r.list_name, (counts.get(r.list_name) || 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
}

async function listForGroup(groupId) {
  const { data, error } = await supabase.from('reminders').select(await columns()).eq('group_id', groupId).eq('status', 'open')
    .order('remind_at', { ascending: true, nullsFirst: false }).limit(20);
  if (error) throw error;
  return data;
}

async function saveFields(id, fields) {
  const { data, error } = await supabase.from('reminders').update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id).select(await columns()).maybeSingle();
  if (error) throw error;
  return data;
}

// Edit: re-validates and re-schedules when the time, repeat, type or alert changes.
// -> { reminder } | { error, status?, code? }
async function updateReminder(r, body, now = new Date()) {
  const { value, error } = m.normalizeInput(body, { partial: true });
  if (error) return { error };
  const useV2 = await v2();
  if (!useV2 && usesV2(value)) return migrationNeeded();
  const fields = { ...value };
  if (!useV2) V2_ONLY.forEach((k) => delete fields[k]);
  const startField = r.anchor_at || r.remind_at;
  const timeChanged = value.remind_at !== undefined || value.repeat !== undefined;
  const scheduleChanged = timeChanged || (useV2 && (value.kind !== undefined || value.alert_minutes !== undefined || value.all_day !== undefined));
  if (scheduleChanged) {
    const repeat = value.repeat || r.repeat;
    const remindAt = value.remind_at !== undefined ? value.remind_at : startField;
    let kind = value.kind || m.kindOf(r);
    // Old behaviour: giving a to-do a time makes it a reminder; clearing a reminder's time makes it a to-do.
    if (!value.kind && timeChanged) {
      if (kind === 'todo' && remindAt && !r.remind_at) kind = 'reminder';
      else if (kind === 'reminder' && !remindAt) kind = 'todo';
    }
    if ((kind === 'event' || kind === 'bill') && !remindAt) return { error: 'Events and bills need a date and time' };
    let start = remindAt;
    const allDay = value.all_day !== undefined ? value.all_day : r.all_day === true;
    if (allDay && start) start = bangkokMidnightOf(start).toISOString();
    const alertMinutes = value.alert_minutes !== undefined ? value.alert_minutes : (r.alert_minutes === undefined ? null : r.alert_minutes);
    const sched = m.initialSchedule({ remindAt: start, repeat, kind, alertMinutes }, now);
    if (sched.error) return { error: sched.error };
    Object.assign(fields, sched, r.status === 'done' && repeat === 'none' ? { next_fire_at: null } : {});
    if (useV2) {
      fields.kind = kind;
      const newStart = sched.remind_at || null;
      const endBase = value.remind_at !== undefined ? start : r.remind_at;
      if (newStart && value.end_at && endBase && new Date(newStart) > new Date(endBase)) {
        // A repeating item whose start passed moved to its next occurrence: the given end moves with it.
        fields.end_at = new Date(new Date(value.end_at).getTime() + (new Date(newStart) - new Date(endBase))).toISOString();
      } else if (newStart && value.end_at === undefined && r.end_at && r.remind_at) {
        // The start moved (edit, or rolled to the next occurrence): keep the length.
        fields.end_at = new Date(new Date(newStart).getTime() + (new Date(r.end_at) - new Date(r.remind_at))).toISOString();
      }
      if (allDay && newStart && !(fields.end_at || r.end_at)) fields.end_at = new Date(new Date(newStart).getTime() + BANGKOK_DAY).toISOString();
      if (kind === 'event') fields.importance = 0;
    }
  } else if (value.importance !== undefined && useV2 && m.kindOf(r) === 'event') {
    fields.importance = 0;
  }
  if (fields.importance !== undefined && !scheduleChanged && r.status === 'open' && r.fire_count > 0 && r.repeat === 'none') {
    // Already pushed: the remaining follow-ups follow the new level.
    const follow = m.nextFollowup({ ...r, importance: fields.importance }, now);
    fields.next_fire_at = follow ? follow.toISOString() : null;
  }
  const endCheck = fields.end_at || (value.end_at === undefined ? r.end_at : null);
  const startCheck = fields.remind_at || r.remind_at;
  if (useV2 && endCheck && startCheck && new Date(endCheck) < new Date(startCheck)) return { error: 'The end must not be before the start' };
  return { reminder: await saveFields(r.id, fields) };
}

// Done / Snooze / Stop / Reopen. -> { reminder } | { error }
async function act(r, action, now = new Date(), opts = {}) {
  const patch = m.applyAction(r, action, now, opts);
  if (patch.error) return { error: patch.error };
  if (!Object.keys(patch).length) return { reminder: r };
  return { reminder: await saveFields(r.id, patch) };
}

async function deleteReminder(id) {
  const { error } = await supabase.from('reminders').delete().eq('id', id);
  if (error) throw error;
}

// Due pushes. `scope` narrows a run (tests): { lineUserId } or { ids }.
async function dueReminders(now, { lineUserId, ids, limit = 200 } = {}) {
  let q = supabase.from('reminders').select(await columns()).eq('status', 'open').not('next_fire_at', 'is', null)
    .lte('next_fire_at', now.toISOString()).order('next_fire_at').limit(limit);
  if (lineUserId) q = q.eq('line_user_id', lineUserId);
  if (ids) q = q.in('id', ids);
  const { data, error } = await q;
  if (error) throw error;
  return data;
}

// Optimistic claim: only one process wins a given (id, next_fire_at), so a
// second server instance can't push the same reminder twice.
async function claim(r, patch) {
  const { data, error } = await supabase.from('reminders').update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', r.id).eq('status', 'open').eq('next_fire_at', r.next_fire_at).select(await columns());
  if (error) throw error;
  return data[0] || null;
}

// ---- Notes ----
const NOTE_COLUMNS = 'id, body, note_date, pinned, created_at, updated_at';
const YMD = /^\d{4}-\d{2}-\d{2}$/;

function normalizeNote(body, { partial = false } = {}) {
  const v = {};
  if (!partial || body.body !== undefined) {
    const text = typeof body.body === 'string' ? body.body.trim() : '';
    if (!text) return { error: 'Note text is required' };
    if (text.length > 5000) return { error: 'Note is too long (5000 characters max)' };
    v.body = text;
  }
  if (body.note_date !== undefined) {
    if (!YMD.test(String(body.note_date)) || Number.isNaN(new Date(`${body.note_date}T00:00:00Z`).getTime())) return { error: 'note_date must be YYYY-MM-DD' };
    v.note_date = body.note_date;
  }
  if (body.pinned !== undefined) v.pinned = body.pinned === true;
  return { value: v };
}

async function listNotes(lineUserId, { from, to }) {
  let q = supabase.from('notes').select(NOTE_COLUMNS).eq('line_user_id', lineUserId);
  if (from) q = q.gte('note_date', from);
  if (to) q = q.lte('note_date', to);
  const { data, error } = await q.order('pinned', { ascending: false }).order('note_date', { ascending: false }).order('created_at', { ascending: false }).limit(300);
  if (error) throw error;
  return data;
}

async function createNote(lineUserId, body, todayYmd) {
  const { value, error } = normalizeNote(body);
  if (error) return { error };
  const { data, error: dbError } = await supabase.from('notes').insert({ line_user_id: lineUserId, note_date: todayYmd, ...value })
    .select(NOTE_COLUMNS).single();
  if (dbError) throw dbError;
  return { note: data };
}

async function updateNote(lineUserId, id, body) {
  const { value, error } = normalizeNote(body, { partial: true });
  if (error) return { error };
  const { data, error: dbError } = await supabase.from('notes').update({ ...value, updated_at: new Date().toISOString() })
    .eq('id', id).eq('line_user_id', lineUserId).select(NOTE_COLUMNS).maybeSingle();
  if (dbError) throw dbError;
  return { note: data };
}

async function deleteNote(lineUserId, id) {
  const { error } = await supabase.from('notes').delete().eq('id', id).eq('line_user_id', lineUserId);
  if (error) throw error;
}

module.exports = {
  hasTasksV2, listNames, createReminder, getReminder, canAct, listForUser, listForGroup, updateReminder, act, deleteReminder, dueReminders, claim,
  listNotes, createNote, updateNote, deleteNote, normalizeNote,
};
