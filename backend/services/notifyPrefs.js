// Per-type notification switches (migration 036, users.notify_off: the types
// a user turned off). The master switch (notifications_enabled) still gates
// everything; this only narrows it. Until 036 is applied, nothing is muted.
const supabase = require('../config/supabase');

const NOTIFY_TYPES = ['budget', 'bills', 'digest', 'report', 'nudges'];

const columnMissing = (error) => error && (error.code === '42703' || /notify_off/.test(error.message || ''));

// The ids among `ids` that turned `type` off (one query for a job's whole list).
async function mutedFor(type, ids) {
  const list = [...new Set(ids)].filter(Boolean);
  if (!list.length) return new Set();
  let q = supabase.from('users').select('line_user_id, notify_off').contains('notify_off', [type]);
  if (list.length <= 300) q = q.in('line_user_id', list); // keep the URL short; a big job asks for everyone muted
  const { data, error } = await q;
  if (error) {
    if (!columnMissing(error)) console.error(`notifyPrefs.mutedFor(${type}):`, error.message);
    return new Set();
  }
  return new Set((data || []).map((u) => u.line_user_id));
}

async function wants(lineUserId, type) {
  return !(await mutedFor(type, [lineUserId])).has(lineUserId);
}

// The user's off list, or null before migration 036.
async function getMuted(lineUserId) {
  const { data, error } = await supabase.from('users').select('notify_off').eq('line_user_id', lineUserId).maybeSingle();
  if (error) return null;
  return (data && data.notify_off) || [];
}

module.exports = { NOTIFY_TYPES, mutedFor, wants, getMuted, columnMissing };
