export const ARCHIVE_FILE_EXTENSION = ".json.enc";

export function suggestArchiveFilename(now = new Date()): string {
  return `wavvon-archive-${now.toISOString().slice(0, 10)}${ARCHIVE_FILE_EXTENSION}`;
}
