// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../i18n/i18n";
import type { ThemesController } from "../../hooks/useThemes";
import { sha256Hex, type ThemeListing } from "../../themes/gallery";
import { exportTheme, newTheme } from "../../themes/theme";
import { ThemesGallery } from "../ThemesGallery";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const colors = { "--text": "#ffffff", "--text-muted": "#dddddd", "--bg": "#000000", "--surface": "#111111", "--bg-elevated": "#111111", "--accent": "#ff8fb1", "--accent-text": "#000000" };

let host: HTMLElement;
let root: Root;
let controller: ThemesController;
let listing: ThemeListing;

beforeAll(async () => { await initI18n("en"); });
beforeEach(async () => {
  const pkg = newTheme("Sakura", "dark");
  pkg.manifest.colors.dark = colors;
  const bytes = exportTheme(pkg);
  listing = {
    id: "l1",
    author_pubkey: "ed25519:aa",
    name: "Sakura",
    metadata: { colors: { dark: colors } },
    download_url: "https://x/y.wavvontheme",
    sha256: await sha256Hex(bytes),
    listed_at: 1,
  };
  controller = {
    themes: [],
    preview: null,
    mode: "dark",
    systemDark: true,
    startPreview: vi.fn(),
    discardPreview: vi.fn(),
    keepPreview: vi.fn(),
    saveTheme: vi.fn(async () => {}),
  } as unknown as ThemesController;
  const fetchWithTimeout = async (url: string) =>
    url.includes("/api/themes")
      ? Response.json({ themes: [listing], total: 1 })
      : url.includes("/api/identities/")
        ? Response.json({ name: "Hana" })
        : new Response(bytes as BodyInit);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => {
    root.render(<I18nextProvider i18n={i18n}><ThemesGallery controller={controller} fetchWithTimeout={fetchWithTimeout} discoveryUrl="https://d" /></I18nextProvider>);
  });
  await act(async () => { await vi.waitFor(() => expect(host.querySelector(".tg-card")).not.toBeNull(), { timeout: 3000 }); });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const button = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === label)!;
const click = async (b: HTMLElement) => {
  await act(async () => { b.click(); });
};
const settled = (check: () => void) => act(async () => { await vi.waitFor(check, { timeout: 3000 }); });

describe("the gallery", () => {
  it("draws a miniature from the listing's colours", () => {
    expect(host.querySelector(".tg-mini .te-stage")).not.toBeNull();
  });

  it("shows the author by name, never the raw key line, and no repeated title", async () => {
    await settled(() => expect(host.querySelector(".tg-author-name")?.textContent).toBe("By Hana"));
    expect(host.querySelector(".tg-author")).toBeNull();
    expect(host.textContent).not.toContain("Browse themes");
  });

  it("Prova starts a trial without installing", async () => {
    await click(button("Try"));
    await settled(() => expect(controller.startPreview).toHaveBeenCalledTimes(1));
    expect(controller.saveTheme).not.toHaveBeenCalled();
  });

  it("Installa saves without wearing", async () => {
    await click(button("Install"));
    await settled(() => expect(controller.saveTheme).toHaveBeenCalledTimes(1));
    expect(controller.startPreview).not.toHaveBeenCalled();
  });

  it("drops the trial when the page is left", () => {
    act(() => root.unmount());
    expect(controller.discardPreview).toHaveBeenCalled();
    root = createRoot(host);
  });
});
