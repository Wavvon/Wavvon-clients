// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { exportTheme, type ThemePackage } from "../../../themes/theme";
import { hoverOf } from "../../../themes/colorMath";
import { COLOR_ROLES } from "../../../themes/themeRoles";
import { DraftProvider, useDraftRegistry } from "../../settings/SettingsDraft";
import { ThemeEditor } from "../ThemeEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const darkMap = {
  "--bg": "#0b1530", "--bg-elevated": "#1a2a5c", "--bg-sunken": "#081028", "--surface": "#1a2a5c", "--surface-hover": "#26314f",
  "--text": "#e8ecf8", "--text-muted": "#a9b4d0", "--text-faint": "#5d6a8f", "--accent": "#5b8def", "--accent-hover": "#6f9bf2",
  "--accent-text": "#081028", "--info": "#7d90ad", "--info-hover": "#91a3bd", "--success": "#4cc38a", "--warning": "#e8b33c",
  "--danger": "#e05a52", "--danger-hover": "#ee6c63", "--danger-bg": "rgba(224, 90, 82, 0.12)", "--border": "#26314f",
  "--ring": "rgba(91, 141, 239, 0.5)", "--overlay": "rgba(8, 9, 12, 0.72)",
};
const pkg = (over: Partial<ThemePackage["manifest"]> = {}): ThemePackage => ({
  manifest: { format: "wavvon.theme", version: 1, name: "Notte blu", colors: { dark: { ...darkMap }, light: {} }, ...over },
  files: {},
});

let host: HTMLElement;
let root: Root;
let refuseLeave: () => boolean;

beforeAll(async () => { await initI18n("en"); });
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.querySelectorAll(".tr-overlay").forEach((e) => e.remove());
});

function Harness({ children }: { children: React.ReactNode }) {
  const reg = useDraftRegistry();
  refuseLeave = reg.refuseLeave;
  return <DraftProvider value={reg.register}>{children}</DraftProvider>;
}

async function mount(seed = pkg(), props: Partial<React.ComponentProps<typeof ThemeEditor>> = {}) {
  const onMain = vi.fn(async () => {});
  const onClose = vi.fn();
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Harness>
          <ThemeEditor seed={{ id: "t1", pkg: seed }} breadcrumb={["Appearance"]} mainLabel="Save and use" initialScheme="dark" onMain={onMain} onClose={onClose} {...props} />
        </Harness>
      </I18nextProvider>,
    );
  });
  return { onMain, onClose };
}

const q = <T extends Element = HTMLElement>(sel: string) => document.body.querySelector<T>(sel);
const buttons = () => [...document.body.querySelectorAll("button")];
const button = (text: string | RegExp) => buttons().find((b) => (typeof text === "string" ? b.textContent === text : text.test(b.textContent ?? ""))) as HTMLButtonElement;
const click = (el: Element | undefined | null) => act(async () => { el!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
const part = (id: string) => q(`[data-part="${id}"]`);
const popover = () => q(".te-popover");
const role = (name: RegExp) => [...document.body.querySelectorAll<HTMLButtonElement>(".te-role")].find((b) => name.test(b.textContent ?? ""))!;
const hex = () => q<HTMLInputElement>(".te-hex-input")!;

async function type(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
}

describe("the editor window", () => {
  it("shows the breadcrumb, the editable name, the variants, and the buttons of the top bar", async () => {
    await mount();
    expect(q(".tr-crumb")!.textContent).toBe("Appearance ›");
    expect(q<HTMLInputElement>('input[aria-label="Theme name"]')!.value).toBe("Notte blu");
    expect(button("All colours")).toBeTruthy();
    expect(button("Import")).toBeTruthy();
    expect(button("Export")).toBeTruthy();
    expect(button("Save and use")).toBeTruthy();
    expect(q('button[aria-label="Close"]')).toBeTruthy();
  });

  it("a variant the theme does not have is shown disabled, the other is on", async () => {
    await mount(pkg({ colors: { dark: { ...darkMap } } }));
    const light = button("Light");
    expect(light.disabled).toBe(true);
    expect(button("Dark").getAttribute("aria-checked")).toBe("true");
  });

  it("switching variant edits the other map", async () => {
    const { onMain } = await mount();
    await click(button("Light"));
    await click(part("event"));
    await click(role(/Accent/));
    await type(hex(), "#112233");
    await click(button("Save and use"));
    const saved = (onMain.mock.calls[0] as unknown as [ThemePackage])[0];
    expect(saved.manifest.colors.light!["--accent"]).toBe("#112233");
    expect(saved.manifest.colors.dark!["--accent"]).toBe("#5b8def");
  });
});

describe("a part's colours", () => {
  it("clicking a part opens the colours it is drawn with, each with how many places use it", async () => {
    await mount();
    await click(part("event"));
    expect(popover()!.getAttribute("aria-label")).toBe("Card (raised surface)");
    expect(popover()!.textContent).toContain("Every colour is a role of the theme: changing it here changes it everywhere it is used.");
    const accent = role(/^Accent/);
    expect(accent.textContent).toMatch(/Accent\s*· \d+ places?/);
    expect(role(/^Surface/)).toBeTruthy();
    expect(role(/^Border/)).toBeTruthy();
    expect(popover()!.textContent).toContain("Shadow");
    expect(popover()!.textContent).toContain("Corners");
    expect(popover()!.textContent).toContain("10px");
  });

  it("the member list and a tab reach the accent too", async () => {
    await mount();
    await click(part("members"));
    expect(role(/^Success/)).toBeTruthy();
    await click(part("topbar"));
    expect(role(/^Accent/)).toBeTruthy();
  });

  it("choosing a role opens the picker in place, with its contrast and the colours worked out from it", async () => {
    await mount();
    await click(part("topbar"));
    await click(role(/^Accent/));
    expect(hex().value).toBe("#5b8def");
    expect(popover()!.textContent).toContain("Contrast where it is used");
    expect(popover()!.textContent).toContain("Text on the button");
    expect(popover()!.textContent).toContain("Mention on the panel");
    expect(popover()!.textContent).toContain("Worked out from here:");
    expect(role(/^Accent/).textContent).toMatch(/places?, dotted/);
  });

  it("while a role is selected every place using it is dotted", async () => {
    await mount();
    await click(part("topbar"));
    expect(q(".te-work style")!.textContent).toBe("");
    await click(role(/^Accent/));
    const rule = q(".te-work style")!.textContent!;
    expect(rule).toContain(".te-stage :is(");
    expect(rule).toContain(".composer-send");
    expect(rule).toContain("dotted");
    await click(role(/^Accent/));
    expect(q(".te-work style")!.textContent).toBe("");
  });

  it("typing a hex changes the role and its hover; saving hands the theme over", async () => {
    const { onMain } = await mount();
    await click(part("topbar"));
    await click(role(/^Accent/));
    await type(hex(), "#ff8fb1");
    const saved = async () => { await click(button("Save and use")); return (onMain.mock.calls[0] as unknown as [ThemePackage])[0]; };
    const out = await saved();
    expect(out.manifest.colors.dark!["--accent"]).toBe("#ff8fb1");
    expect(out.manifest.colors.dark!["--accent-hover"]).toBe(hoverOf("#ff8fb1", "dark"));
  });

  it("a hex that is not a colour changes nothing", async () => {
    const { onMain } = await mount();
    await click(part("topbar"));
    await click(role(/^Accent/));
    await type(hex(), "#zz");
    await click(button("Save and use"));
    expect((onMain.mock.calls[0] as unknown as [ThemePackage])[0].manifest.colors.dark!["--accent"]).toBe("#5b8def");
  });

  it("every contrast under 4.5 is flagged and 'lighten' fixes them all at once", async () => {
    const low = pkg();
    low.manifest.colors.dark!["--accent"] = "#26314f";
    await mount(low);
    await click(part("topbar"));
    await click(role(/^Accent/));
    expect(popover()!.textContent!.match(/⚠/g)!.length).toBe(2);
    await click(popover()!.querySelector(".te-fix"));
    expect(hex().value).not.toBe("#26314f");
    expect(popover()!.textContent).not.toContain("⚠");
  });

  it("resets one colour, and 'Reset these colours' resets the part's", async () => {
    const { onMain } = await mount();
    await click(part("event"));
    await click(role(/^Accent/));
    await type(hex(), "#ff8fb1");
    await click(button("Reset this colour"));
    await click(button("Reset these colours"));
    await click(button("Save and use"));
    const colors = (onMain.mock.calls[0] as unknown as [ThemePackage])[0].manifest.colors.dark!;
    expect(colors["--accent"]).toBeUndefined();
    expect(colors["--surface"]).toBeUndefined();
    expect(colors["--bg"]).toBe("#0b1530");
  });

  it("the shadow and the corners are set for the variant", async () => {
    const { onMain } = await mount();
    await click(part("event"));
    await click(popover()!.querySelector<HTMLButtonElement>('[role="radio"][aria-checked="false"]')!);
    const slider = q<HTMLInputElement>(".te-range")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { setter.call(slider, "16"); slider.dispatchEvent(new Event("input", { bubbles: true })); });
    await click(button("Save and use"));
    const colors = (onMain.mock.calls[0] as unknown as [ThemePackage])[0].manifest.colors.dark!;
    expect(colors["--skin-radius-scale"]).toBe("1.6");
    expect(colors["--shadow-md"]).toBe("none");
  });

  it("'All colours' lists every role", async () => {
    await mount();
    await click(button("All colours"));
    expect(document.body.querySelectorAll(".te-role").length).toBe(COLOR_ROLES.length);
    expect(role(/^Accent on hover/)).toBeTruthy();
  });

  it("a role no place of the preview draws says so", async () => {
    await mount();
    await click(button("All colours"));
    expect(role(/^Overlay/).textContent).toContain("not in the preview");
  });
});

describe("the chips", () => {
  it("each opens a popover in the same style as the colours one", async () => {
    await mount();
    for (const [chip, title] of [["Background · image, blur", "Background · image, blur"], ["Icons and sounds", "Icons and sounds"], ["Default layout", "Default layout"]] as const) {
      await click(button(chip));
      expect(popover()!.getAttribute("aria-label")).toBe(title);
      expect(popover()!.classList.contains("te-popover")).toBe(true);
    }
  });

  it("the background controls wait for an image", async () => {
    await mount();
    await click(button("Background · image, blur"));
    expect(popover()!.querySelector<HTMLInputElement>(".te-range")!.disabled).toBe(true);
    expect(button("Remove the background").disabled).toBe(true);
  });

  it("with an image its settings are live, and removing it takes the image away", async () => {
    const withBg = pkg({ background: { image: "background.png", fit: "cover", dim: 0.45, panel_opacity: 0.85, blur: 0 } });
    withBg.files["background.png"] = new Uint8Array([1]);
    const { onMain } = await mount(withBg);
    await click(button("Background · image, blur"));
    expect(popover()!.querySelector<HTMLInputElement>(".te-range")!.disabled).toBe(false);
    await click(button("Remove the background"));
    await click(button("Save and use"));
    const saved = (onMain.mock.calls[0] as unknown as [ThemePackage])[0];
    expect(saved.manifest.background).toBeUndefined();
    expect(saved.files).toEqual({});
  });

  it("the layout defaults are chosen per key and saved in the theme", async () => {
    const { onMain } = await mount();
    await click(button("Default layout"));
    const select = [...popover()!.querySelectorAll("select")][3];
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    await act(async () => { setter.call(select, "compact"); select.dispatchEvent(new Event("change", { bubbles: true })); });
    await click(button("Save and use"));
    expect((onMain.mock.calls[0] as unknown as [ThemePackage])[0].manifest.layout).toEqual({ density: "compact" });
  });

  it("an icon and a sound can be cleared one at a time", async () => {
    const withMedia = pkg({ icons: { mic: "icons/mic.svg" } });
    withMedia.files["icons/mic.svg"] = new Uint8Array([1]);
    const { onMain } = await mount(withMedia);
    await click(button("Icons and sounds"));
    await click(popover()!.querySelector('button[aria-label="Clear Microphone"]'));
    await click(button("Save and use"));
    const saved = (onMain.mock.calls[0] as unknown as [ThemePackage])[0];
    expect(saved.manifest.icons).toBeUndefined();
    expect(saved.files).toEqual({});
  });
});

describe("the icons and sounds popover", () => {
  it("names each slot in plain language and shows what is set", async () => {
    const withMedia = pkg({ icons: { mic: "icons/mic.png" }, sounds: { voice_join: "sounds/voice_join.ogg" } });
    withMedia.files["icons/mic.png"] = new Uint8Array([1]);
    withMedia.files["sounds/voice_join.ogg"] = new Uint8Array([1]);
    await mount(withMedia);
    await click(button("Icons and sounds"));
    const text = popover()!.textContent!;
    expect(text).toContain("Someone joins voice");
    expect(text).toContain("Hang up");
    expect(text).not.toContain("phone-off");
    expect(text).toContain("voice_join.ogg");
    expect(popover()!.querySelector('button[aria-label="Play Someone joins voice"]')).not.toBeNull();
    expect(popover()!.querySelectorAll(".te-slot-thumb")).toHaveLength(1);
  });
});

describe("leaving", () => {
  it("closes at once when nothing changed", async () => {
    const { onClose } = await mount();
    await click(q('button[aria-label="Close"]'));
    expect(onClose).toHaveBeenCalled();
    expect(refuseLeave()).toBe(false);
  });

  it("asks before discarding, and keeps the work on 'no'", async () => {
    const { onClose } = await mount();
    await click(part("topbar"));
    await click(role(/^Accent/));
    await type(hex(), "#ff8fb1");
    await click(q('button[aria-label="Close"]'));
    expect(onClose).not.toHaveBeenCalled();
    expect(q(".confirm-modal, [role='dialog'][aria-modal='true'].confirm, .modal")!.textContent).toContain("Discard the changes to Notte blu?");
    await click(button("Cancel"));
    expect(onClose).not.toHaveBeenCalled();
    expect(hex().value).toBe("#ff8fb1");
    await click(q('button[aria-label="Close"]'));
    await click(button("Discard"));
    expect(onClose).toHaveBeenCalled();
  });

  it("an unsaved edit blocks leaving settings too, until it is saved", async () => {
    await mount();
    expect(refuseLeave()).toBe(false);
    await click(part("topbar"));
    await click(role(/^Accent/));
    await type(hex(), "#ff8fb1");
    expect(refuseLeave()).toBe(true);
  });

  it("Escape closes the popover first, then asks to leave", async () => {
    const { onClose } = await mount();
    await click(part("topbar"));
    await click(role(/^Accent/));
    await type(hex(), "#ff8fb1");
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(popover()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(document.body.textContent).toContain("Discard the changes to Notte blu?");
  });

  it("closes after the main button stores the theme, and shows what the store refused", async () => {
    const failing = vi.fn(async () => { throw new Error("The hub refused it"); });
    const { onClose } = await mount(pkg(), { onMain: failing });
    await click(button("Save and use"));
    expect(q(".tr-status")!.textContent).toBe("The hub refused it");
    expect(onClose).not.toHaveBeenCalled();
    const { onClose: closed } = await mount();
    await click(button("Save and use"));
    expect(closed).toHaveBeenCalled();
  });
});

describe("import and export", () => {
  async function pickFile(bytes: Uint8Array) {
    const input = q<HTMLInputElement>('input[type="file"][aria-label="Import"]')!;
    const file = new File([bytes as BlobPart], "x.wavvontheme");
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
  const other = () => exportTheme({ manifest: { format: "wavvon.theme", version: 1, name: "Altro", colors: { dark: { "--accent": "#ff8fb1" } } }, files: {} });

  it("replaces the theme with the file's when nothing was changed", async () => {
    await mount();
    await pickFile(other());
    expect(q<HTMLInputElement>('input[aria-label="Theme name"]')!.value).toBe("Altro");
  });

  it("asks before replacing edits, and a broken file says why", async () => {
    await mount();
    await click(part("topbar"));
    await click(role(/^Accent/));
    await type(hex(), "#ff8fb1");
    await pickFile(other());
    expect(document.body.textContent).toContain("Replace the theme with Altro?");
    await click(button("Cancel"));
    expect(q<HTMLInputElement>('input[aria-label="Theme name"]')!.value).toBe("Notte blu");
    await pickFile(new Uint8Array([1, 2, 3]));
    expect(q(".tr-status.bad")).not.toBeNull();
  });
});
