-- Model routing (services/aiRoutes.js): which provider served each AI call,
-- so the ops dashboard can show cost per task per model. Counts only, as
-- before. Until this runs, aiCall writes the provider into model ("typhoon:...").
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS provider TEXT;
