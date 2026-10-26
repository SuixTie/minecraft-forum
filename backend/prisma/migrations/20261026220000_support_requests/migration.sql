CREATE TABLE forum_schema.support_ticket (
  ticket_id SERIAL PRIMARY KEY,
  requester_id INTEGER NOT NULL REFERENCES forum_schema.users(user_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  kind VARCHAR(20) NOT NULL CHECK (kind IN ('technical', 'account', 'other')),
  contact_email VARCHAR(255) NOT NULL,
  subject VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'closed')),
  answer TEXT,
  answered_by INTEGER REFERENCES forum_schema.users(user_id) ON DELETE SET NULL ON UPDATE CASCADE,
  consent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX support_ticket_requester_id_created_at_idx ON forum_schema.support_ticket(requester_id, created_at);
CREATE INDEX support_ticket_status_created_at_idx ON forum_schema.support_ticket(status, created_at);
CREATE TABLE forum_schema.support_attachment (
  ticket_id INTEGER NOT NULL REFERENCES forum_schema.support_ticket(ticket_id) ON DELETE CASCADE ON UPDATE CASCADE,
  upload_id UUID NOT NULL REFERENCES forum_schema.upload(upload_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  PRIMARY KEY(ticket_id, upload_id)
);
