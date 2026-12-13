import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { StreamRtc } from "@wavvon/core";
import "./pip.css";

(async () => {

  const video = document.getElementById("video") as HTMLVideoElement;
  const placeholder = document.getElementById("placeholder") as HTMLElement;
  const closeBtn = document.getElementById("close-btn") as HTMLElement;
  const clickThroughBtn = document.getElementById("click-through-btn") as HTMLElement;
  const opacity = document.getElementById("opacity") as HTMLInputElement;
  // Each floating window carries the stream it shows, so several can be open
  // at once and each hears only its own events.
  const key = new URLSearchParams(location.search).get("key") ?? "";
  const storedOpacity = (() => {
    try { return localStorage.getItem("wavvon:pip-opacity"); } catch { return null; }
  })();
  if (storedOpacity) opacity.value = storedOpacity;
  document.body.style.opacity = opacity.value;
  opacity.addEventListener("input", () => {
    document.body.style.opacity = opacity.value;
    try { localStorage.setItem("wavvon:pip-opacity", opacity.value); } catch { /* storage off: keep it for this window only */ }
  });
  clickThroughBtn.addEventListener("click", () => {
    void invoke("set_pip_click_through", { key, on: true });
  });

  function showPlaceholder(visible: boolean) {
    placeholder.style.display = visible ? "flex" : "none";
    video.style.display = visible ? "none" : "block";
  }

  showPlaceholder(true);

  // This window opens its own receive-only connection; the main window relays its signalling over a
  // socket it opened for this window (ScreenShareOverlay, startPipRelay).
  let rtc: StreamRtc | null = null;
  await listen<Record<string, unknown>>(`pip-rtc-in-${key}`, (event) => { rtc?.handle(event.payload); });
  await listen<{ hasAudio: boolean }>(`pip-rtc-${key}`, (event) => {
    rtc?.closeAll();
    const current = new StreamRtc((m) => { void emit(`pip-rtc-out-${key}`, m).catch(() => {}); }, {
      onFailed: () => showPlaceholder(true),
    });
    rtc = current;
    current.view(key, event.payload.hasAudio).then((media) => {
      if (rtc !== current) return;
      video.srcObject = media;
      video.play().catch(() => {});
      showPlaceholder(false);
    }).catch(() => showPlaceholder(true));
  });

  await listen(`pip-stream-stop-${key}`, () => {
    rtc?.closeAll();
    rtc = null;
    video.srcObject = null;
    video.load();
    showPlaceholder(true);
  });

  // Told last, once every listener above is in place.
  await emit(`pip-ready-${key}`, null);

  closeBtn.addEventListener("click", async () => {
    await emit(`pip-close-${key}`, null);
  });
})();
