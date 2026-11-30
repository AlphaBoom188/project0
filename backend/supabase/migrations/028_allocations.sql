-- 028: Allocate (MUEK_REDESIGN_HANDOFF.md 2.5, section 3). Splitting money
-- from one account to several places is saved as ONE record: the transfers it
-- creates carry allocation_id, so History shows one row and Undo reverses all
-- of them and their balances. Saved splits ("Payday split") are templates.

CREATE TABLE IF NOT EXISTS allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  line_user_id TEXT NOT NULL REFERENCES users(line_user_id) ON DELETE CASCADE,
  from_account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  total NUMERIC(12, 2) NOT NULL CHECK (total > 0),
  mode TEXT NOT NULL DEFAULT 'amount' CHECK (mode IN ('amount', 'percent')),
  parts JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS allocations_user_idx ON allocations (line_user_id, created_at DESC);

ALTER TABLE transactions ADD COLUMN IF NOT EXISTS allocation_id UUID REFERENCES allocations(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS transactions_allocation_idx ON transactions (allocation_id) WHERE allocation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS allocation_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  line_user_id TEXT NOT NULL REFERENCES users(line_user_id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  mode TEXT NOT NULL DEFAULT 'amount' CHECK (mode IN ('amount', 'percent')),
  rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS allocation_templates_user_idx ON allocation_templates (line_user_id);

ALTER TABLE allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE allocation_templates ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
