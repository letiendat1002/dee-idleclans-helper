-- A finding reaches every channel that subscribed to insights, not only the first
-- one to poll.
--
-- The queue used to be claimed globally: `claim` flipped `status` to 'sent' and
-- stamped one `channel_id`, so with several servers the oldest subscription took
-- every finding and the newer ones waited for a queue that never filled again.
-- Delivery is per channel now; `insights.status` keeps its old meaning — whether
-- anyone has taken the finding yet — so a detection pattern still queues once.
CREATE TABLE IF NOT EXISTS insight_deliveries (
  insight_id   BIGINT      NOT NULL REFERENCES insights (id) ON DELETE CASCADE,
  channel_id   BIGINT      NOT NULL,
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (insight_id, channel_id)
);

CREATE INDEX IF NOT EXISTS idx_insight_deliveries_channel
  ON insight_deliveries (channel_id);

-- A finding already posted must not post again in the same channel.
INSERT INTO insight_deliveries (insight_id, channel_id)
SELECT id, channel_id
FROM insights
WHERE status = 'sent' AND channel_id IS NOT NULL
ON CONFLICT DO NOTHING;
