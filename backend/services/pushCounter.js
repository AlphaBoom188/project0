// Counts LINE pushes (they use the official account's monthly quota; replies
// don't) into ai_usage as feature 'push' rows with no tokens, so the ops
// agent can project the month (MUEK_VOICE_AND_GUARDRAILS.md section 10).
// Best effort and quiet before migration 030.
const supabase = require('../config/supabase');

let missing = false;
function count(to, n = 1) {
  if (missing || process.env.AI_USAGE === 'off') return;
  supabase.from('ai_usage').insert({ feature: 'push', model: null, line_user_id: String(to).startsWith('U') ? to : null, prompt_tokens: 0, completion_tokens: n }).then(({ error }) => {
    if (error && /ai_usage|schema cache|does not exist|PGRST205|42P01/i.test(`${error.code} ${error.message}`)) missing = true;
  }, () => {});
}

module.exports = { count };
