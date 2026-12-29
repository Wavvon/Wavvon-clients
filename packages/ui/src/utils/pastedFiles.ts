/** The files a paste brings, or none when its text is what should be pasted. */
export function pastedFiles(data: DataTransfer | null): File[] {
  const files = Array.from(data?.files ?? []);
  if (!data || files.length === 0) return [];
  // A spreadsheet or a page copies text and a picture of it: the text wins.
  // A file manager may add the names of the copied files: those are no text.
  const names = files.map((f) => f.name);
  const lines = data.getData("text/plain").split(/[\r\n]+/).filter((l) => l.trim());
  return lines.every((l) => names.includes(l.trim().split("/").pop() ?? "")) ? files : [];
}

/** Browsers call every copied picture "image.png" and date it at the paste. A
 *  file of that name copied from a folder keeps its own, older, date. */
export function isUnnamedPicture(file: File, now = Date.now()): boolean {
  return /^image\.\w+$/i.test(file.name) && file.type.startsWith("image/") && now - file.lastModified < 5000;
}

/** "2026-12-30 14.05.09", local time, with nothing a file name cannot hold. */
export function fileNameTime(at: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())} ${p(at.getHours())}.${p(at.getMinutes())}.${p(at.getSeconds())}`;
}
