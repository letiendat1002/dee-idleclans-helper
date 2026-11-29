-- The vendor's own trade history: what actually changed hands, not what is
-- listed. A bucket holds the average, the range it reached and the units that
-- moved in one window, so the price analysis never has to compare an ask with a
-- trade average (`docs/CONVENTIONS.md` §2.2).
--
-- A window without trades is a missing row, never a zero: `avg`, `low`, `high`
-- and `units` are nullable so "nothing traded" cannot be read as "traded at 0".
--
-- `source = 'derived'` is reserved for buckets this project computes itself.
-- Nothing produces one yet: the vendor serves every period directly.
CREATE TABLE IF NOT EXISTS trade_buckets (
  item_id   INTEGER     NOT NULL,
  period    TEXT        NOT NULL CHECK (period IN ('1d', '7d', '30d', '1y')),
  bucket_at TIMESTAMPTZ NOT NULL,
  avg       NUMERIC,
  low       NUMERIC,
  high      NUMERIC,
  units     BIGINT,
  source    TEXT        NOT NULL DEFAULT 'vendor' CHECK (source IN ('vendor', 'derived')),
  PRIMARY KEY (item_id, period, bucket_at)
);

-- The window scan: every item of one period, oldest first.
CREATE INDEX IF NOT EXISTS idx_trade_buckets_period ON trade_buckets (period, bucket_at);

-- The market index of one day: the median return of the trusted items, so a
-- price move can be told apart from the market moving with it.
--
-- `method_version` names the method that produced the number, so a threshold
-- change cannot mix two methods in one series.
CREATE TABLE IF NOT EXISTS market_index_daily (
  day            DATE    PRIMARY KEY,
  value          NUMERIC NOT NULL,
  items_count    INTEGER NOT NULL,
  method_version TEXT    NOT NULL
);
