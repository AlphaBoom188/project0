-- 031: group bills created and reminded from the app (POST /groups/:u/:group_id/bills,
-- POST /groups/:u/bills/:bill_id/remind). Both columns are optional: the code
-- works without them (no due date stored; the 6-hour remind limit is then
-- kept in memory only).
ALTER TABLE group_expenses
  ADD COLUMN IF NOT EXISTS due_date DATE,
  ADD COLUMN IF NOT EXISTS last_reminded_at TIMESTAMPTZ;

NOTIFY pgrst, 'reload schema';
