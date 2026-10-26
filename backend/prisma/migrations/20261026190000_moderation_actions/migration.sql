ALTER TABLE forum_schema.topic
  ADD COLUMN is_pinned BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE forum_schema.topic
SET is_pinned = TRUE, status = 'open'
WHERE status = 'pinned';

ALTER TABLE forum_schema.ban
  ALTER COLUMN admin_id DROP NOT NULL,
  ADD COLUMN moderator_user_id INTEGER REFERENCES forum_schema.users(user_id) ON DELETE SET NULL;

ALTER TABLE forum_schema.complaint
  ADD COLUMN reviewed_by_user_id INTEGER REFERENCES forum_schema.users(user_id) ON DELETE SET NULL;
