-- 030: AI cost counter (MUEK_VOICE_AND_GUARDRAILS.md section 10). One row per
-- OpenAI call: feature, model, token counts, latency. Counts only, never the
-- prompt, the reply or anything the user sent. Kept 30 days (jobs/aiUsage.js),
-- listed on the privacy page. Pushes are counted here too (feature 'push:*',
-- no tokens) for the monthly LINE quota projection.

CREATE TABLE IF NOT EXISTS ai_usage (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  feature TEXT NOT NULL,
  model TEXT,
  line_user_id TEXT,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  audio_seconds INTEGER,
  ms INTEGER,
  ok BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS ai_usage_created_idx ON ai_usage (created_at);
CREATE INDEX IF NOT EXISTS ai_usage_feature_idx ON ai_usage (feature, created_at);
ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
