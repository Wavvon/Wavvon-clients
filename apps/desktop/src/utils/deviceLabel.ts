// How this device names itself in the master's device list and in the red
// recovery banner ("Wavvon · Windows"): the app and the system, nothing more.
export function desktopDeviceLabel(ua: string = navigator.userAgent): string {
  const os = /Windows/.test(ua) ? "Windows"
    : /Mac OS X|Macintosh/.test(ua) ? "macOS"
    : /Linux/.test(ua) ? "Linux"
    : "";
  return os ? `Wavvon · ${os}` : "Wavvon";
}
