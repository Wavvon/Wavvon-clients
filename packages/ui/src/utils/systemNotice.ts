/** A system notification for something that waits for the user, when the app
 *  is open but not in front: the hub sends no push to a device with a socket
 *  open, so this is the only nudge such a device gets. */
export function systemNotice(title: string, tag: string): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  if (typeof document !== "undefined" && document.hasFocus()) return;
  try {
    new Notification(title, { tag });
  } catch {
    // a webview without notifications: the in-app notice still shows
  }
}
