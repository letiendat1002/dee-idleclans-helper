-- The `1d` and `7d` trade windows are no longer ingested and no code reads
-- them: `FeatureBuild` reads `30d` and `1y` (`INGEST_PERIODS`), `/graph` draws
-- from `price_daily` and the raw snapshots, and `MarketIndex` reads `30d`.
--
-- The rows are what the manual backfill left behind. The vendor still serves
-- both windows, so a later ingest can rebuild them if a reader appears.
DELETE FROM trade_buckets WHERE period IN ('1d', '7d');
