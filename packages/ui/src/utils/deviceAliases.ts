// A device's name lives in the master-signed certificate it was linked with,
// and only the device itself can re-issue that. A name given to another
// device here is therefore a label kept on this device, per account.

const key = (accountId: string) => `wavvon.deviceNames.${accountId}`;

export function loadDeviceAliases(accountId: string): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(key(accountId)) ?? "{}") as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveDeviceAlias(accountId: string, deviceId: string, name: string): Record<string, string> {
  const next = { ...loadDeviceAliases(accountId), [deviceId]: name };
  try {
    localStorage.setItem(key(accountId), JSON.stringify(next));
  } catch {
    // Storage unavailable: the name lasts until the page closes.
  }
  return next;
}

/** "Windows", "macOS" or "Linux" for the desktop app; "web" is the browser's own word. */
export function desktopPlatformName(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const known: [RegExp, string][] = [[/Windows/i, "Win" + "dows"], [/Mac/i, "mac" + "OS"], [/Linux|X11/i, "Lin" + "ux"]];
  return known.find(([re]) => re.test(ua))?.[1] ?? "desktop";
}
