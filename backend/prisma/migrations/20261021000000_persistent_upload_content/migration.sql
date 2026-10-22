CREATE TABLE "forum_schema"."upload_content" (
  "upload_id" UUID NOT NULL PRIMARY KEY,
  "data" BYTEA NOT NULL,
  "byte_size" INTEGER NOT NULL CHECK ("byte_size" >= 0),
  CONSTRAINT "upload_content_upload_id_fkey" FOREIGN KEY ("upload_id")
    REFERENCES "forum_schema"."upload"("upload_id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Repair only provably decodable UTF-8 filenames previously read as Latin-1.
-- A failed roundtrip leaves the original untouched, including proper Unicode.
DO $$
DECLARE item RECORD; repaired TEXT;
BEGIN
  FOR item IN SELECT upload_id, file_name FROM forum_schema.upload
              WHERE file_name ~ '[ÂÃÐÑ]' LOOP
    BEGIN
      repaired := convert_from(convert_to(item.file_name, 'LATIN1'), 'UTF8');
      IF repaired <> item.file_name THEN
        UPDATE forum_schema.upload SET file_name = repaired WHERE upload_id = item.upload_id;
        UPDATE forum_schema.attachment SET file_name = repaired WHERE upload_id = item.upload_id;
      END IF;
    EXCEPTION WHEN character_not_in_repertoire OR untranslatable_character THEN
      CONTINUE;
    END;
  END LOOP;
END $$;