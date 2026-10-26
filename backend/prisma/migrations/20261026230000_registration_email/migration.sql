-- Existing accounts are not falsely labelled verified and retain access.
ALTER TABLE forum_schema.users ADD COLUMN email_verified_at TIMESTAMPTZ;
CREATE TABLE forum_schema.registration_challenge (
  challenge_id UUID PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  username VARCHAR(50) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  code_digest VARCHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL,
  window_started_at TIMESTAMPTZ NOT NULL,
  send_count INTEGER NOT NULL DEFAULT 1 CHECK (send_count BETWEEN 1 AND 5),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  consumed_at TIMESTAMPTZ
);
CREATE INDEX registration_challenge_sent_at_idx ON forum_schema.registration_challenge(sent_at);
CREATE TABLE forum_schema.registration_mail_quota (
  day DATE PRIMARY KEY,
  sent_count INTEGER NOT NULL DEFAULT 0 CHECK (sent_count >= 0)
);
