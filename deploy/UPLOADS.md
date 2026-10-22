# File persistence

New uploads are stored transactionally in PostgreSQL `forum_schema.upload_content`
(BYTEA plus byte size), separate from metadata. They no longer depend on Render's
ephemeral disk. Normal topic/message queries never select file contents.

The migration is applied by `deploy/start.sh` before the server starts. Back up
PostgreSQL, including `upload_content`; metadata-only dumps do not contain files.
The default total byte budget is 200 MiB, leaving headroom on the free database.
`MAX_UPLOAD_STORAGE_MB` can override it after checking database capacity.
Per-file (10 MiB), per-user count and hourly upload limits still apply.
For larger communities, move binary contents to durable object storage.

Pre-migration disk files are copied into PostgreSQL on an authorized GET if they
still exist. Missing disk bytes cannot be reconstructed from metadata: the endpoint
returns 410 with a re-upload request, avatars fall back to initials, and the UI
shows a clear download error. Restore original files from a real backup, if one is
available, or ask their owners to re-upload. Never substitute invented contents.
Unclaimed draft files are removed by the existing maintenance task after 24 hours;
deleting an Upload cascades to its contents.

Multipart UTF-8 filenames are decoded losslessly. The migration also repairs
valid UTF-8/Latin-1 roundtrips for existing upload and attachment names, leaving
unconvertible or already-Unicode names untouched.
