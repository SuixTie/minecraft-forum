BEGIN;

ALTER TABLE forum_schema.admin
  ADD COLUMN account_status varchar(20) NOT NULL DEFAULT 'active',
  ADD COLUMN created_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE forum_schema.admin_session (
  session_id serial PRIMARY KEY,
  admin_id integer NOT NULL REFERENCES forum_schema.admin(admin_id) ON DELETE CASCADE,
  token uuid NOT NULL DEFAULT gen_random_uuid(),
  started_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at timestamptz(6),
  last_activity timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX admin_session_token_key ON forum_schema.admin_session(token);
CREATE INDEX admin_session_admin_id_idx ON forum_schema.admin_session(admin_id);

ALTER TABLE forum_schema.moderation_event ADD COLUMN executor_admin_id integer
  REFERENCES forum_schema.admin(admin_id) ON DELETE SET NULL;
ALTER TABLE forum_schema.moderation_event
  DROP CONSTRAINT moderation_event_executor_type_check,
  ADD CONSTRAINT moderation_event_executor_type_check
    CHECK (executor_type IN ('user', 'admin', 'system'));
ALTER TABLE forum_schema.support_ticket ADD COLUMN answered_by_admin_id integer
  REFERENCES forum_schema.admin(admin_id) ON DELETE SET NULL;

-- Move only the account explicitly approved by the owner. Other users are untouched.
-- Any unexpected authored content aborts the whole transaction rather than deleting it.
DO $$
DECLARE source forum_schema.users%ROWTYPE;
DECLARE destination integer;
BEGIN
  SELECT u.* INTO source FROM forum_schema.users u
    JOIN forum_schema.role r ON r.role_id = u.role_id
    WHERE u.user_id = 13 AND u.username = 'ForumAdmin_f89223'
      AND u.email = 'forumadmin_f89223@example.invalid' AND r.name = 'admin';
  IF FOUND THEN
    IF source.account_status <> 'active' THEN
      RAISE EXCEPTION 'Approved admin is not active; transfer requires review';
    END IF;
    IF EXISTS (SELECT 1 FROM forum_schema.topic WHERE author_id = source.user_id)
      OR EXISTS (SELECT 1 FROM forum_schema.message WHERE author_id = source.user_id)
      OR EXISTS (SELECT 1 FROM forum_schema.upload WHERE owner_id = source.user_id)
      OR EXISTS (SELECT 1 FROM forum_schema.support_ticket WHERE requester_id = source.user_id)
      OR EXISTS (SELECT 1 FROM forum_schema.complaint WHERE reporter_id = source.user_id)
      OR EXISTS (SELECT 1 FROM forum_schema.reaction WHERE user_id = source.user_id)
      OR EXISTS (SELECT 1 FROM forum_schema.bookmark WHERE user_id = source.user_id)
      OR EXISTS (SELECT 1 FROM forum_schema.subscription WHERE user_id = source.user_id)
      OR EXISTS (SELECT 1 FROM forum_schema.notification WHERE recipient_id = source.user_id)
    THEN RAISE EXCEPTION 'Approved admin has personal forum data; transfer requires review';
    END IF;
    IF EXISTS (SELECT 1 FROM forum_schema.admin WHERE lower(login) = lower(source.username)) THEN
      RAISE EXCEPTION 'Admin login already exists; refusing to overwrite credentials';
    END IF;
    INSERT INTO forum_schema.admin (login, password_hash, role_id, created_at)
      VALUES (source.username, source.password_hash, source.role_id, source.registered_at)
      RETURNING admin_id INTO destination;
    UPDATE forum_schema.moderation_event
      SET executor_type = 'admin', executor_admin_id = destination, executor_user_id = NULL
      WHERE executor_user_id = source.user_id;
    UPDATE forum_schema.complaint
      SET reviewed_by = destination, reviewed_by_user_id = NULL
      WHERE reviewed_by_user_id = source.user_id;
    UPDATE forum_schema.ban
      SET admin_id = destination, moderator_user_id = NULL
      WHERE moderator_user_id = source.user_id;
    UPDATE forum_schema.support_ticket
      SET answered_by_admin_id = destination, answered_by = NULL
      WHERE answered_by = source.user_id;
    -- Sessions/activity cascade; optional audit target references become NULL.
    DELETE FROM forum_schema.users WHERE user_id = source.user_id;
    INSERT INTO forum_schema.moderation_event
      (executor_type, executor_admin_id, action, reason)
      VALUES ('admin', destination, 'migrate_admin_account',
        'ForumAdmin_f89223 перенесён из users в admin по подтверждённому запросу владельца');
  END IF;
END $$;

COMMIT;