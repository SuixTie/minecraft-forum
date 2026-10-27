ALTER TABLE forum_schema.complaint
  ADD COLUMN review_started_at timestamptz,
  ADD COLUMN decision_at timestamptz,
  ADD COLUMN decision_reason text,
  ADD COLUMN content_action varchar(10) NOT NULL DEFAULT 'none',
  ADD COLUMN ban_id integer;
ALTER TABLE forum_schema.complaint
  ADD CONSTRAINT complaint_content_action_check CHECK (content_action IN ('none', 'hide', 'delete')),
  ADD CONSTRAINT complaint_ban_id_fkey FOREIGN KEY (ban_id)
    REFERENCES forum_schema.ban(ban_id) ON DELETE SET NULL ON UPDATE CASCADE;