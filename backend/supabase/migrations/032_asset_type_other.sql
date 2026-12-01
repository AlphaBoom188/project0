-- 032: "Other" assets (MUEK_REDESIGN_HANDOFF.md 2.6, Invest › Add a new asset:
-- Mutual fund / Thai stock / US stock / Crypto / Gold / Other). Other is
-- priced by hand like funds and gold (its latest buy price).
ALTER TABLE asset_holdings DROP CONSTRAINT IF EXISTS asset_holdings_asset_type_check;
ALTER TABLE asset_holdings ADD CONSTRAINT asset_holdings_asset_type_check
  CHECK (asset_type IN ('stock', 'etf', 'crypto', 'mutual_fund', 'gold', 'other'));

NOTIFY pgrst, 'reload schema';
