// The language the bot answers a user in (MUEK_VOICE_AND_GUARDRAILS.md section 2).
// users.reply_language is the user's SETTING (migration 038): 'en' | 'th' | 'auto';
// 'auto' follows the language of their last 1:1 message, kept in memory and in
// users.detected_language. Before 038 the old column held the detected language
// itself (th | en, default th) and there is no setting: that is still what happens
// when the migration isn't applied (legacy mode); setSetting() then says
// migration_needed.
const supabase = require('../config/supabase');

const detectedCache = new Map(); // id -> 'th' | 'en'
const settingCache = new Map(); // id -> 'en' | 'th' | 'auto'
let legacy = false; // detected_language column missing: migration 038 not applied

const isMissing = (error) => error && /detected_language|schema cache|column/i.test(error.message || '');
const norm = (v) => (v === 'en' ? 'en' : 'th');

function remember(lineUserId, lang) {
  if (!lineUserId || (lang !== 'th' && lang !== 'en')) return;
  if (detectedCache.get(lineUserId) === lang) return;
  detectedCache.set(lineUserId, lang);
  const col = legacy ? 'reply_language' : 'detected_language';
  supabase.from('users').update({ [col]: lang }).eq('line_user_id', lineUserId).then(({ error }) => {
    if (isMissing(error)) legacy = true;
  }, () => {});
}

function resolve(setting, detected) {
  if (setting === 'en' || setting === 'th') return setting;
  return detected || 'th';
}

async function load(ids) {
  const { data, error } = await supabase.from('users').select('line_user_id, reply_language, detected_language').in('line_user_id', ids);
  if (error) {
    if (!isMissing(error)) return null;
    legacy = true;
    const r = await supabase.from('users').select('line_user_id, reply_language').in('line_user_id', ids);
    if (r.error) return null;
    return (r.data || []).map((u) => ({ line_user_id: u.line_user_id, reply_language: 'auto', detected_language: u.reply_language }));
  }
  return data || [];
}

function store(row) {
  const setting = ['en', 'th', 'auto'].includes(row.reply_language) ? row.reply_language : 'auto';
  settingCache.set(row.line_user_id, setting);
  if (!detectedCache.has(row.line_user_id) && (row.detected_language === 'th' || row.detected_language === 'en')) detectedCache.set(row.line_user_id, row.detected_language);
}

async function getSetting(lineUserId) {
  if (!lineUserId) return 'auto';
  if (settingCache.has(lineUserId)) return settingCache.get(lineUserId);
  const rows = await load([lineUserId]);
  if (rows && rows[0]) store(rows[0]);
  return settingCache.get(lineUserId) || 'auto';
}

async function get(lineUserId) {
  if (!lineUserId) return 'th';
  if (!settingCache.has(lineUserId)) await getSetting(lineUserId);
  return resolve(settingCache.get(lineUserId), detectedCache.get(lineUserId));
}

// Several users at once (for push jobs): Map id -> lang.
async function getMany(ids) {
  const missing = ids.filter((id) => !settingCache.has(id));
  if (missing.length) for (const r of (await load(missing)) || []) store(r);
  const out = new Map();
  for (const id of ids) out.set(id, resolve(settingCache.get(id), detectedCache.get(id)));
  return out;
}

// Save the user's choice. Returns { ok: true } or { error: 'invalid' | 'migration_needed' | message }.
async function setSetting(lineUserId, value) {
  if (!['en', 'th', 'auto'].includes(value)) return { error: 'invalid' };
  // Before 038 reply_language is the detected language: never write the setting into it.
  const probe = await supabase.from('users').select('detected_language').eq('line_user_id', lineUserId).maybeSingle();
  if (probe.error) { if (isMissing(probe.error)) legacy = true; return { error: legacy ? 'migration_needed' : probe.error.message }; }
  legacy = false;
  const { error } = await supabase.from('users').update({ reply_language: value }).eq('line_user_id', lineUserId);
  settingCache.delete(lineUserId);
  if (error) return { error: /check constraint|violates/i.test(error.message || '') ? 'migration_needed' : error.message };
  settingCache.set(lineUserId, value);
  return { ok: true };
}

module.exports = { remember, get, getMany, getSetting, setSetting };
