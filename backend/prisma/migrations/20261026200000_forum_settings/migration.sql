ALTER TABLE forum_schema.category
  ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

UPDATE forum_schema.category
SET sort_order = category_id;

CREATE TABLE forum_schema.forum_settings (
  setting_id INTEGER PRIMARY KEY DEFAULT 1 CHECK (setting_id = 1),
  registration_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  allowed_file_types TEXT[] NOT NULL DEFAULT ARRAY[
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'application/pdf',
    'application/zip',
    'text/plain'
  ]::TEXT[],
  max_file_size_mb INTEGER NOT NULL DEFAULT 10
    CHECK (max_file_size_mb BETWEEN 1 AND 50),
  max_attachments_per_message INTEGER NOT NULL DEFAULT 5
    CHECK (max_attachments_per_message BETWEEN 1 AND 5),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);