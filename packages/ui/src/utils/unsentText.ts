/** What goes back in a message box after a refused send: the refused text,
 *  ahead of anything written there while it was on its way. */
export function unsentText(refused: string, writtenSince: string): string {
  return [refused, writtenSince].filter((t) => t.trim()).join("\n");
}
