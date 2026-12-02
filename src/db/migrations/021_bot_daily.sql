-- One row per UTC day: the guild count top.gg is told about, and how many slash
-- commands ran. Operational data only: no user or guild identifiers, so it does
-- not contradict the privacy policy's "no analytics" line.
CREATE TABLE IF NOT EXISTS bot_daily (
  day      DATE PRIMARY KEY,
  guilds   INTEGER,
  commands INTEGER NOT NULL DEFAULT 0
);
