import { useEffect, useState } from "react";

/** Where screen-share audio plays; the Voice settings tab writes it. */
export const MEDIA_OUTPUT_KEY = "wavvon.mediaOutputDeviceId";
const CHANGED = "wavvon:media-output-changed";

export function readMediaOutputDevice(): string {
  try { return localStorage.getItem(MEDIA_OUTPUT_KEY) ?? ""; } catch { return ""; }
}

export function writeMediaOutputDevice(id: string): void {
  try {
    if (id) localStorage.setItem(MEDIA_OUTPUT_KEY, id);
    else localStorage.removeItem(MEDIA_OUTPUT_KEY);
  } catch { /* no storage */ }
  window.dispatchEvent(new Event(CHANGED));
}

/** The chosen device, live: a share already playing moves when it changes. */
export function useMediaOutputDevice(): string {
  const [id, setId] = useState(readMediaOutputDevice);
  useEffect(() => {
    const sync = () => setId(readMediaOutputDevice());
    window.addEventListener(CHANGED, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CHANGED, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return id;
}
