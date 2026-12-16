export const BACKUP_FILE_EXTENSION = ".wavvon-backup";

export function suggestBackupFilename(label: string, now = new Date()): string {
  const stamp = now.toISOString().slice(0, 10);
  const slug = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `wavvon-${slug || "account"}-${stamp}${BACKUP_FILE_EXTENSION}`;
}
