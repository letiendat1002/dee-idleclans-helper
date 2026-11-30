-- The three features the price patterns need and the earlier feature row did
-- not carry.
--
-- `volume_ratio` is the window's own volume rate against the rate it usually
-- carries, so a volume regime can be told apart from a busy item.
--
-- `scale` is the scale the robust z-score of the row was measured in, so a
-- move can be compared against the very number the row was built with.
--
-- `span_days` is the real distance between the first and the last bucket of
-- the window, so a weekly window reports weeks and never claims ninety days.
--
-- The columns land here so the table that holds a feature row is not patched
-- by an earlier migration.
ALTER TABLE item_features
  ADD COLUMN IF NOT EXISTS volume_ratio NUMERIC,
  ADD COLUMN IF NOT EXISTS scale       NUMERIC,
  ADD COLUMN IF NOT EXISTS span_days   NUMERIC;
