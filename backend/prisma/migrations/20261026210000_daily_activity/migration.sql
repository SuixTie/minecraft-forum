CREATE TABLE forum_schema.daily_activity (
  user_id INTEGER NOT NULL REFERENCES forum_schema.users(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
  day DATE NOT NULL,
  PRIMARY KEY(user_id, day)
);
CREATE INDEX daily_activity_day_idx ON forum_schema.daily_activity(day);
-- Only observed session endpoints are recoverable, not all days between them.
INSERT INTO forum_schema.daily_activity(user_id, day)
SELECT user_id, (started_at AT TIME ZONE 'UTC')::date FROM forum_schema.user_session
UNION SELECT user_id, (last_activity AT TIME ZONE 'UTC')::date FROM forum_schema.user_session
ON CONFLICT DO NOTHING;

ALTER TABLE forum_schema.forum_settings
  ADD COLUMN activity_tracking_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
