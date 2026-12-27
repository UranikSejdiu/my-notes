/** Backups are a single JSON file; larger files are refused on export and import. */
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
/** Warn early enough that a few more photos do not make export fail. */
export const BACKUP_WARNING_BYTES = 40 * 1024 * 1024;

/** Android's own cloud backup skips an app whose data is larger than this. */
export const CLOUD_BACKUP_LIMIT_BYTES = 25 * 1024 * 1024;
export const CLOUD_WARNING_BYTES = 20 * 1024 * 1024;

export function cloudBackupWarning(bytes: number): string | null {
  const limit = formatMegabytes(CLOUD_BACKUP_LIMIT_BYTES);
  if (bytes > CLOUD_BACKUP_LIMIT_BYTES) return `Android's cloud backup stops at ${limit} per app, so it no longer covers your notes. Use weekly auto-export, or remove large attachments.`;
  if (bytes > CLOUD_WARNING_BYTES) return `Your notes are close to ${limit}, where Android's cloud backup stops covering them.`;
  return null;
}

export type BackupSizeStatus = "ok" | "near" | "over";

export function backupSizeStatus(bytes: number): BackupSizeStatus {
  if (bytes > MAX_BACKUP_BYTES) return "over";
  if (bytes > BACKUP_WARNING_BYTES) return "near";
  return "ok";
}

export function formatMegabytes(bytes: number): string {
  const megabytes = Math.max(0, bytes) / (1024 * 1024);
  // "0.0 MB" reads like an empty or broken backup, so small sizes use KB.
  if (megabytes < 0.1) return `${Math.max(1, Math.ceil(Math.max(0, bytes) / 1024))} KB`;
  return `${megabytes < 10 ? megabytes.toFixed(1) : Math.round(megabytes)} MB`;
}

const SHRINK_HINT = "Remove attachments you no longer need, or replace large photos and files with smaller ones, then export again.";

/** Settings summary for the estimated size of the next export. */
export function backupSizeMessage(bytes: number): { status: BackupSizeStatus; text: string } {
  const status = backupSizeStatus(bytes);
  const size = `Estimated backup size: ${formatMegabytes(bytes)} of ${formatMegabytes(MAX_BACKUP_BYTES)}.`;
  if (status === "over") return { status, text: `${size} This is over the backup limit, so export will not work. ${SHRINK_HINT}` };
  if (status === "near") return { status, text: `${size} This is close to the backup limit. Attachments take up most of the space, so consider removing ones you no longer need.` };
  return { status, text: size };
}

/**
 * Warning shown after an attachment is added, or null when the backup is still
 * comfortably below the limit. `before` and `after` are estimated backup sizes.
 */
export function attachmentSizeWarning(before: number, after: number): string | null {
  const status = backupSizeStatus(after);
  if (status === "over") return `With this attachment your backup would be about ${formatMegabytes(after)}, over the ${formatMegabytes(MAX_BACKUP_BYTES)} limit, and export will stop working. Remove it or other attachments before your next backup.`;
  if (status === "near" && backupSizeStatus(before) === "ok") return `Your backup is now about ${formatMegabytes(after)}, close to the ${formatMegabytes(MAX_BACKUP_BYTES)} limit. Keep an eye on large attachments.`;
  if (before <= CLOUD_BACKUP_LIMIT_BYTES && after > CLOUD_BACKUP_LIMIT_BYTES) return cloudBackupWarning(after);
  return null;
}

export class BackupTooLargeError extends Error {
  readonly bytes: number;
  constructor(bytes: number, attachmentBytes: number) {
    const share = attachmentBytes > 0 ? ` Attachments take up ${formatMegabytes(attachmentBytes)} of it.` : "";
    super(`This backup is too large to export: it would be about ${formatMegabytes(bytes)}, and the limit is ${formatMegabytes(MAX_BACKUP_BYTES)}.${share} ${SHRINK_HINT}`);
    this.name = "BackupTooLargeError";
    this.bytes = bytes;
  }
}

/** Approximate bytes that unsaved attachment edits add to the stored data. */
export function pendingAttachmentBytes(current: readonly { base64: string }[], saved: readonly { base64: string }[]): number {
  const kept = new Set(saved);
  let bytes = 0;
  for (const row of current) if (!kept.has(row)) bytes += row.base64.length + 200;
  const remaining = new Set(current);
  for (const row of saved) if (!remaining.has(row)) bytes -= row.base64.length + 200;
  return bytes;
}
