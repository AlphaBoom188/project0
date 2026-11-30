// When Muek may push (MUEK_VOICE_AND_GUARDRAILS.md section 3). Pushes cost the
// official account's message quota and buzz the phone, so:
//   - quiet hours 22:00-07:00 Bangkok for anything unrequested;
//   - at most 2 unrequested pushes a day per user (day summary, nudge,
//     monthly report, budget pushes, tips); reminders the user set, bills due
//     and group bills they're part of don't count (they asked for those);
//   - the 20:00 nudge stops after 3 ignored in a row and comes back after the
//     next entry.
// Counters live in memory and, once migration 029 is applied, in users
// (push_day, push_count, nudge_ignored) so a restart doesn't reset them.
const supabase = require('../config/supabase');

const DAILY_MAX = 2;
const NUDGE_MAX_IGNORED = 3;
const mem = new Map(); // id -> { day, count, nudgeIgnored, lastNudge }
let columnsMissing = false;

const bkkNow = (now = new Date()) => new Date(now.getTime() + 7 * 3600000);
const today = (now) => bkkNow(now).toISOString().slice(0, 10);
const inQuietHours = (now = new Date()) => { const h = bkkNow(now).getUTCHours(); return h >= 22 || h < 7; };

async function state(lineUserId, now = new Date()) {
  let s = mem.get(lineUserId);
  if (!s && !columnsMissing) {
    const { data, error } = await supabase.from('users').select('push_day, push_count, nudge_ignored').eq('line_user_id', lineUserId).maybeSingle();
    if (error) columnsMissing = /push_day|column/i.test(error.message) || columnsMissing;
    else if (data) s = { day: data.push_day, count: data.push_count || 0, nudgeIgnored: data.nudge_ignored || 0 };
  }
  s = s || { day: today(now), count: 0, nudgeIgnored: 0 };
  if (s.day !== today(now)) { s.day = today(now); s.count = 0; }
  mem.set(lineUserId, s);
  return s;
}

function persist(lineUserId, s) {
  if (columnsMissing) return;
  supabase.from('users').update({ push_day: s.day, push_count: s.count, nudge_ignored: s.nudgeIgnored }).eq('line_user_id', lineUserId).then(({ error }) => {
    if (error && /push_day|column/i.test(error.message)) columnsMissing = true;
  }, () => {});
}

// May an unrequested push go out now? Counts it when it may.
async function allowUnrequested(lineUserId, { now = new Date(), kind = 'push' } = {}) {
  if (inQuietHours(now)) return false;
  const s = await state(lineUserId, now);
  if (kind === 'nudge' && s.nudgeIgnored >= NUDGE_MAX_IGNORED) return false;
  if (s.count >= DAILY_MAX) return false;
  s.count += 1;
  if (kind === 'nudge') { s.nudgeIgnored += 1; s.lastNudge = s.day; }
  persist(lineUserId, s);
  return true;
}

// An entry was logged (any channel) or the nudge was answered: nudges resume.
async function nudgeAnswered(lineUserId) {
  const s = await state(lineUserId);
  if (s.nudgeIgnored === 0) return;
  s.nudgeIgnored = 0;
  persist(lineUserId, s);
}

module.exports = { allowUnrequested, nudgeAnswered, inQuietHours, DAILY_MAX, NUDGE_MAX_IGNORED, _reset: () => mem.clear(), _nextDay: (id) => { const s = mem.get(id); if (s) s.day = '1970-01-01'; } };
