export interface PttConfig {
  enabled: boolean;
  key: string; // KeyboardEvent.code, e.g. "Space", "KeyT"
}

const PTT_KEY = "wavvon.ptt";

export function loadPttConfig(): PttConfig {
  try {
    const raw = localStorage.getItem(PTT_KEY);
    if (raw) return JSON.parse(raw) as PttConfig;
  } catch { /* fall through */ }
  return { enabled: false, key: "Space" };
}

export function savePttConfig(cfg: PttConfig) {
  try {
    localStorage.setItem(PTT_KEY, JSON.stringify(cfg));
  } catch { /* ignore */ }
  // Let App re-read the config live.
  window.dispatchEvent(new Event("wavvon:ptt"));
}
