-- Per-type notification switches (Account > Notifications): the types a user
-- turned off. Values: budget, bills, digest, report, nudges (morning briefing
-- keeps its own column, users.morning_briefing). Empty = everything on.
ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_off TEXT[] NOT NULL DEFAULT '{}';

-- Credit cards (Account > Accounts and cards > Edit account): the card's
-- limit and the day of the month its payment is due. NULL = not set.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(14, 2) CHECK (credit_limit IS NULL OR credit_limit >= 0);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS due_day INTEGER CHECK (due_day IS NULL OR due_day BETWEEN 1 AND 31);
