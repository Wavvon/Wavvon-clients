/** The DM list, or none when it cannot be read. DMs live on the home hub:
 *  without one there are none to list, which is not an error to show, and
 *  nothing else on a hub may wait on them. Any other failure is reported. */
export async function conversationsOrNone<T>(load: () => Promise<T[]>, report: (message: string) => void): Promise<T[]> {
  try {
    return await load();
  } catch (e) {
    if (!String(e).includes("no_home_hub")) report(String(e));
    return [];
  }
}
