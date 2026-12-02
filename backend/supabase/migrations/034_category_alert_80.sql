-- 034: per-category "Alert me at 80%" (budget sheet in the LIFF app). When on,
-- an expense that moves the category past 80% of its budget gets a heads-up
-- (in-app toast, or a LINE push for other channels); 100% always alerts.
-- The backend works without this column: saves ignore it and turning the
-- switch on answers 503 migration_needed.
ALTER TABLE categories ADD COLUMN IF NOT EXISTS alert_at_80 BOOLEAN NOT NULL DEFAULT FALSE;

NOTIFY pgrst, 'reload schema';
