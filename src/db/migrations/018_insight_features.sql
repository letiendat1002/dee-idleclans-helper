-- The daily features of every tradeable item: what the price analysis reads
-- instead of the book.
--
-- A row is recomputable from `trade_buckets` and the market index -- the
-- features are a pure function of the buckets -- so every claim the bot makes
-- can be checked against the data it came from.
--
-- `method_version` names the method that produced the row, so a threshold
-- change cannot mix two methods in one series.
--
-- One row per item, period and day: the primary key is the whole key of the
-- table, and the upsert that fills it makes a second run of the same day
-- overwrite the same rows instead of adding a second series.
CREATE TABLE IF NOT EXISTS item_features (
  item_id        INTEGER NOT NULL,
  period         TEXT    NOT NULL CHECK (period IN ('30d', '1y')),
  as_of          DATE    NOT NULL,
  buckets        INTEGER NOT NULL,
  price          NUMERIC,
  pct_rank       NUMERIC,
  range_pos      NUMERIC,
  robust_z       NUMERIC,
  ret            NUMERIC,
  beta           NUMERIC,
  residual       NUMERIC,
  fluctuation    NUMERIC,
  multiple       NUMERIC,
  units_per_hour NUMERIC,
  trust          NUMERIC NOT NULL,
  events         JSONB   NOT NULL,
  method_version TEXT    NOT NULL,
  PRIMARY KEY (item_id, period, as_of)
);

-- The daily card cap of an insight channel: at most two cards a day, and a
-- channel may ask for none. The column lands here so the table that owns the
-- channel is not patched by a later migration.
ALTER TABLE insight_channels
  ADD COLUMN IF NOT EXISTS max_cards_per_day INTEGER NOT NULL DEFAULT 2
  CHECK (max_cards_per_day BETWEEN 0 AND 5);
