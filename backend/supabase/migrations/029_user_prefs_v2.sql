-- 029: preferences the redesign and the bot's voice need.
--   hide_on_open      Account > Hide amounts on open (the eye starts on)
--   setup_dismissed   Home > Get set up was hidden
--   reply_language    th | en: the bot answers in the language of the user's
--                     last 1:1 message (MUEK_VOICE_AND_GUARDRAILS.md section 2)
--   nudge_ignored     20:00 nudges ignored in a row (stops at 3, resets on the
--                     next entry); tips_sent: onboarding tips already sent
--   push_day / push_count  unrequested pushes today (at most 2 a day)

ALTER TABLE users ADD COLUMN IF NOT EXISTS hide_on_open BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS setup_dismissed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reply_language TEXT NOT NULL DEFAULT 'th' CHECK (reply_language IN ('th', 'en'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS nudge_ignored SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tips_sent TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE users ADD COLUMN IF NOT EXISTS push_day DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS push_count SMALLINT NOT NULL DEFAULT 0;

NOTIFY pgrst, 'reload schema';
