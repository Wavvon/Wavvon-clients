// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { currentLanguageId, initI18n, languageOptions, setLanguage } from "@wavvon/i18n";
import { sha256Hex } from "../../themes/gallery";
import { createMemoryPackageStore } from "../../themes/packageStore";
import type { LanguageListing } from "../../languages/gallery";
import { asLangPackBytes, type LanguageStore } from "../../languages/langPack";
import { LanguagesGallery } from "../LanguagesGallery";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
let store: LanguageStore;
let listing: LanguageListing;
let urls: string[];
let tampered = false;

const strings = {
  "settings.language.gallery.search": "PACK-search",
  "settings.language.gallery.keep": "PACK-keep",
  "settings.language.gallery.discard": "PACK-discard",
  "settings.language.gallery.previewing": "PACK-trying {name}",
};

beforeAll(async () => { await initI18n("en"); });
beforeEach(async () => {
  await setLanguage("en");
  tampered = false;
  urls = [];
  store = createMemoryPackageStore() as unknown as LanguageStore;
  const bytes = asLangPackBytes(new TextEncoder().encode(JSON.stringify({ format: "wavvon.lang", version: 1, code: "en", name: "Pirate", strings })));
  listing = {
    id: "l1",
    author_pubkey: "ed25519:" + "ab".repeat(32),
    code: "en",
    name: "Pirate",
    coverage: 0.9,
    client_version: "0.12.0",
    description: "Arr",
    download_url: "https://x/pirate.wavvonlang",
    sha256: await sha256Hex(bytes),
    listed_at: 1,
  };
  const fetchWithTimeout = async (url: string) => {
    urls.push(url);
    if (url.includes("/api/languages")) return Response.json({ languages: [listing], total: 1 });
    if (url.includes("/api/identities/")) return Response.json({ name: "Captain Flint" });
    return new Response((tampered ? new Uint8Array([1, 2, 3]) : bytes) as BodyInit);
  };
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <LanguagesGallery fetchWithTimeout={fetchWithTimeout} discoveryUrl="https://d" store={store} />
      </I18nextProvider>,
    );
  });
  await settled(() => expect(host.querySelector(".tg-card")).not.toBeNull());
});
afterEach(async () => {
  act(() => root.unmount());
  host.remove();
  await setLanguage("en");
});

const button = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === label)!;
const click = async (b: HTMLElement) => { await act(async () => { b.click(); }); };
// Each poll runs inside act, so the state the work set is flushed before the check reads the DOM.
const settled = async (check: () => void | Promise<void>) => {
  const until = Date.now() + 3000;
  for (;;) {
    await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
    try { await check(); return; } catch (e) { if (Date.now() > until) throw e; }
  }
};

describe("the language gallery", () => {
  it("shows code, coverage, version, description and the author by name", async () => {
    await settled(() => expect(host.textContent).toContain("By Captain Flint"));
    const text = host.querySelector(".tg-card")!.textContent!;
    for (const part of ["Pirate", "en", "90% translated", "Made for version 0.12.0", "Arr"]) expect(text).toContain(part);
  });

  it("filters by coverage", async () => {
    const select = host.querySelector("select")!;
    await act(async () => {
      select.value = "full";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host.querySelector(".tg-card")).toBeNull();
  });

  it("Prova wears the pack but the bar stays in the previous language", async () => {
    await click(button("Try"));
    await settled(() => expect(host.querySelector("[role=status]")).not.toBeNull());
    expect(currentLanguageId()).toMatch(/^trial:/);
    expect(host.querySelector("input")!.placeholder).toBe("PACK-search");
    const bar = host.querySelector("[role=status]")!;
    expect(bar.textContent).toContain("You are trying Pirate");
    expect(bar.textContent).toContain("Keep");
    expect(bar.textContent).toContain("Discard");
    expect(languageOptions().some((o) => o.id.startsWith("trial:"))).toBe(true);
  });

  it("Scarta puts the previous language back and forgets the pack", async () => {
    await click(button("Try"));
    await settled(() => expect(host.querySelector("[role=status]")).not.toBeNull());
    await click(button("Discard"));
    await settled(() => expect(currentLanguageId()).toBe("en"));
    expect(host.querySelector("[role=status]")).toBeNull();
    expect(host.querySelector("input")!.placeholder).toBe("Search by name or code…");
    expect(languageOptions().some((o) => o.id.startsWith("trial:"))).toBe(false);
    expect((await store.list()).length).toBe(0);
  });

  it("Tieni installs and switches", async () => {
    await click(button("Try"));
    await settled(() => expect(host.querySelector("[role=status]")).not.toBeNull());
    await click(button("Keep"));
    await settled(() => expect(host.querySelector("[role=status]")).toBeNull());
    const [saved] = await store.list();
    expect(saved.sha256).toBe(listing.sha256);
    expect(currentLanguageId()).toBe(saved.id);
    expect(languageOptions().filter((o) => o.id.startsWith("trial:"))).toHaveLength(0);
  });

  it("Installa stores without switching, then reads Installed", async () => {
    await click(button("Install"));
    await settled(async () => expect((await store.list()).length).toBe(1));
    expect(currentLanguageId()).toBe("en");
    await settled(() => expect(button("Installed").disabled).toBe(true));
  });

  it("refuses a download that does not match the listed hash", async () => {
    tampered = true;
    await click(button("Try"));
    await settled(() => expect(host.querySelector("[role=alert]")?.textContent).toMatch(/hash/));
    expect(currentLanguageId()).toBe("en");
  });

  it("leaving the page mid-trial discards it", async () => {
    await click(button("Try"));
    await settled(() => expect(host.querySelector("[role=status]")).not.toBeNull());
    act(() => root.unmount());
    await vi.waitFor(() => expect(currentLanguageId()).toBe("en"), { timeout: 3000 });
    expect(languageOptions().some((o) => o.id.startsWith("trial:"))).toBe(false);
    root = createRoot(host);
  });
});
