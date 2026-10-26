import { db } from './core.js';
import { uploadDir } from './files.js';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
const cutoff = new Date(Date.now() - 24 * 3600000);
try {
  const pending = await db.registrationChallenge.deleteMany({ where: { sent_at: { lt: cutoff } } });
  const quotas = await db.registrationMailQuota.deleteMany({ where: { day: { lt: new Date(Date.now() - 7 * 86400000) } } });
  const result = await db.userSession.updateMany({
    where: { started_at: { lt: cutoff }, ended_at: null },
    data: { ended_at: new Date() },
  });
  const candidates = await db.upload.findMany({
    where: { created_at: { lt: cutoff }, attachment_upload_id_links: { none: {} }, support_attachments: { none: {} } },
  });
  let removed = 0;
  for (const file of candidates) {
    // Do not delete avatars or files concurrently claimed by a composer.
    const deleted = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT upload_id FROM forum_schema.upload WHERE upload_id=${file.upload_id}::uuid FOR UPDATE`;
      if (await tx.user.count({ where: { avatar_url: `/api/files/${file.upload_id}` } }))
        return false;
      const r = await tx.upload.deleteMany({
        where: { upload_id: file.upload_id, attachment_upload_id_links: { none: {} }, support_attachments: { none: {} } },
      });
      return r.count > 0;
    });
    if (deleted) {
      await unlink(path.join(uploadDir, path.basename(file.storage_path))).catch(
        (e: NodeJS.ErrnoException) => {
          if (e.code !== 'ENOENT') throw e;
        },
      );
      removed++;
    }
  }
  console.log(JSON.stringify({ pendingRegistrationsRemoved: pending.count, oldMailQuotasRemoved: quotas.count, sessionsClosed: result.count, unusedFilesRemoved: removed }));
} finally {
  await db.$disconnect();
}
