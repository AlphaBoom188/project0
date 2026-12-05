-- Round 2, phase a: Tasks types (owner-approved 2026-12-05, docs/design/round2/HANDOFF.md).
-- One add sheet for Event, Reminder, To-do, Bill and Note. Notes stay in the
-- notes table; bills stay recurring rules (no second bill store) and get an
-- alert reminder linked by recurring_id. Priority Normal / Important / Urgent
-- is the existing reminders.importance 0 / 1 / 2.
-- Optional and degrading like 028-036: until this runs the app keeps reminders,
-- to-dos and notes working and says events, lists and bills need it.
-- Safe to run twice: the backfills only run the first time.

-- reminders: type, end, all-day, alert offset, list, linked bill rule.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'reminders' AND column_name = 'kind') THEN
    ALTER TABLE reminders ADD COLUMN kind VARCHAR(10) NOT NULL DEFAULT 'reminder';
    -- Existing rows: reminder, or todo when they have no time.
    UPDATE reminders SET kind = 'todo' WHERE remind_at IS NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'reminders' AND column_name = 'list_name') THEN
    ALTER TABLE reminders ADD COLUMN list_name VARCHAR(40) NOT NULL DEFAULT 'Personal';
    -- The old reminder categories become list names ("Finance", "Work"...); none or "other" -> Personal.
    UPDATE reminders SET list_name = initcap(category) WHERE category IS NOT NULL AND category <> 'other';
  END IF;
END $$;

ALTER TABLE reminders ADD COLUMN IF NOT EXISTS end_at TIMESTAMP WITH TIME ZONE;           -- events: when it ends (all-day: the day after, exclusive)
ALTER TABLE reminders ADD COLUMN IF NOT EXISTS all_day BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE reminders ADD COLUMN IF NOT EXISTS alert_minutes INTEGER;                     -- minutes before the start (negative = after, e.g. -540 = 09:00 on an all-day item); NULL = no alert
ALTER TABLE reminders ADD COLUMN IF NOT EXISTS recurring_id UUID REFERENCES recurring_transactions(id) ON DELETE CASCADE; -- kind = bill: its rule

ALTER TABLE reminders DROP CONSTRAINT IF EXISTS reminders_kind_check;
ALTER TABLE reminders ADD CONSTRAINT reminders_kind_check CHECK (kind IN ('event', 'reminder', 'todo', 'bill', 'note'));
ALTER TABLE reminders DROP CONSTRAINT IF EXISTS reminders_end_check;
ALTER TABLE reminders ADD CONSTRAINT reminders_end_check CHECK (end_at IS NULL OR (remind_at IS NOT NULL AND end_at >= remind_at));
ALTER TABLE reminders DROP CONSTRAINT IF EXISTS reminders_alert_check;
ALTER TABLE reminders ADD CONSTRAINT reminders_alert_check CHECK (alert_minutes IS NULL OR alert_minutes BETWEEN -1440 AND 40320);
ALTER TABLE reminders DROP CONSTRAINT IF EXISTS reminders_list_check;
ALTER TABLE reminders ADD CONSTRAINT reminders_list_check CHECK (char_length(btrim(list_name)) BETWEEN 1 AND 40);
ALTER TABLE reminders DROP CONSTRAINT IF EXISTS reminders_bill_check;
ALTER TABLE reminders ADD CONSTRAINT reminders_bill_check CHECK (kind <> 'bill' OR recurring_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_reminders_recurring ON reminders(recurring_id) WHERE recurring_id IS NOT NULL;

-- recurring_transactions (bills): log the expense on Paid, and the account it's paid from.
ALTER TABLE recurring_transactions ADD COLUMN IF NOT EXISTS log_on_paid BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE recurring_transactions ADD COLUMN IF NOT EXISTS from_account_id UUID REFERENCES accounts(id) ON DELETE SET NULL;

NOTIFY pgrst, 'reload schema';
