// The language the bot answers a user in (MUEK_VOICE_AND_GUARDRAILS.md section 2):
// the language of their last 1:1 message, Thai by default. Kept in memory and
// in users.reply_language (migration 029) for pushes; before that migration
// the database write is skipped quietly and pushes use Thai.
const supabase = require('../config/supabase');

const cache = new Map();
let columnMissing = false;

function remember(lineUserId, lang) {
  if (!lineUserId || (lang !== 'th' && lang !== 'en')) return;
  if (cache.get(lineUserId) === lang) return;
  cache.set(lineUserId, lang);
  if (columnMissing) return;
  supabase.from('users').update({ reply_language: lang }).eq('line_user_id', lineUserId).then(({ error }) => {
    if (error && /reply_language|schema cache|column/i.test(error.message)) columnMissing = true;
  }, () => {});
}

async function get(lineUserId) {
  if (!lineUserId) return 'th';
  if (cache.has(lineUserId)) return cache.get(lineUserId);
  if (columnMissing) return 'th';
  const { data, error } = await supabase.from('users').select('reply_language').eq('line_user_id', lineUserId).maybeSingle();
  if (error) { if (/reply_language|column/i.test(error.message)) columnMissing = true; return 'th'; }
  const lang = data && data.reply_language === 'en' ? 'en' : 'th';
  cache.set(lineUserId, lang);
  return lang;
}

// Several users at once (for push jobs): Map id -> lang.
async function getMany(ids) {
  const out = new Map();
  const missing = ids.filter((id) => { if (cache.has(id)) { out.set(id, cache.get(id)); return false; } return true; });
  if (missing.length && !columnMissing) {
    const { data, error } = await supabase.from('users').select('line_user_id, reply_language').in('line_user_id', missing);
    if (error && /reply_language|column/i.test(error.message)) columnMissing = true;
    for (const r of data || []) { const l = r.reply_language === 'en' ? 'en' : 'th'; cache.set(r.line_user_id, l); out.set(r.line_user_id, l); }
  }
  for (const id of ids) if (!out.has(id)) out.set(id, 'th');
  return out;
}

module.exports = { remember, get, getMany };
