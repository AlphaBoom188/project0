-- Bot language setting (owner decision 2026-12-05).
-- users.reply_language becomes the user's CHOICE: 'en' | 'th' | 'auto'
-- ('auto' = answer in the language of the last 1:1 message, the old behaviour).
-- The language detected from messages moves to the new users.detected_language.
-- Existing users become 'auto' so nothing changes for them; new users get 'en'.
-- Until this runs, services/userLanguage.js keeps the old behaviour and the
-- setting answers 503 migration_needed. Safe to run twice.
ALTER TABLE users ADD COLUMN IF NOT EXISTS detected_language TEXT CHECK (detected_language IN ('th', 'en'));

-- Run only once: while the old CHECK (th | en, no 'auto') still exists, copy the
-- detected value, drop every CHECK that mentions reply_language, add the new one
-- and make existing users 'auto'. A second run finds no old CHECK and changes
-- nothing, so it never resets users who later chose en or th.
DO $$
DECLARE c RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'users'::regclass AND contype = 'c'
             AND pg_get_constraintdef(oid) LIKE '%reply_language%' AND pg_get_constraintdef(oid) NOT LIKE '%auto%') THEN
    UPDATE users SET detected_language = reply_language WHERE detected_language IS NULL;
    FOR c IN SELECT conname FROM pg_constraint
             WHERE conrelid = 'users'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%reply_language%'
    LOOP
      EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', c.conname);
    END LOOP;
    ALTER TABLE users ADD CONSTRAINT users_reply_language_check CHECK (reply_language IN ('en', 'th', 'auto'));
    UPDATE users SET reply_language = 'auto' WHERE reply_language IN ('en', 'th');
  END IF;
END $$;

ALTER TABLE users ALTER COLUMN reply_language SET DEFAULT 'en';

NOTIFY pgrst, 'reload schema';
