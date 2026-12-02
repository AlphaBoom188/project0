-- 035: People: small IOUs outside group bills ("Ann owes you ฿450" /
-- "You owe Ann ฿450"), from Forward to Muek or added in the app. Settled by
-- a transfer slip (private payment-slips bucket, under the user's folder) or
-- marked by hand. An optional reminder is a normal reminders row.
-- Only the extracted fields are kept; never the forwarded message.
CREATE TABLE IF NOT EXISTS ious (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  line_user_id VARCHAR(255) NOT NULL REFERENCES users(line_user_id) ON DELETE CASCADE,
  person_name VARCHAR(60) NOT NULL,
  direction VARCHAR(16) NOT NULL CHECK (direction IN ('they_owe_me', 'i_owe_them')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  note VARCHAR(120),
  due_date DATE,
  reminder_id UUID REFERENCES reminders(id) ON DELETE SET NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
  settled_at TIMESTAMP WITH TIME ZONE,
  settled_method VARCHAR(10) CHECK (settled_method IN ('slip', 'marked')),
  slip_path TEXT,
  source VARCHAR(10) NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'forward')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ious_user_status ON ious (line_user_id, status, created_at DESC);
ALTER TABLE ious ENABLE ROW LEVEL SECURITY; -- service role only, like every table

NOTIFY pgrst, 'reload schema';
