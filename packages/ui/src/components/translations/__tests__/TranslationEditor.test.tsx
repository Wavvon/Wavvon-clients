// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { TRANSLATABLE_KEYS } from "@wavvon/i18n";
import type { LangManifest } from "../../../languages/langPack";
import { DraftProvider, useDraftRegistry } from "../../settings/SettingsDraft";
import { TranslationEditor } from "../TranslationEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "alliance.voice.confirm.title";
const NEW_KEY = TRANSLATABLE_KEYS[TRANSLATABLE_KEYS.length - 1];
const LOCKED = "recovery.queue.empty";

const manifest = (strings: Record<string, string> = {}): LangManifest => ({
  format: "wavvon.lang", version: 1, code: "sc", name: "Sardu", client_version: "0.10.0", source_keys: TRANSLATABLE_KEYS.slice(0, -1), strings,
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
});

function Harness({ children }: { children: React.ReactNode }) {
  const reg = useDraftRegistry();
  refuseLeave = reg.refuseLeave;
  return <DraftProvider value={reg.register}>{children}</DraftProvider>;
}

async function mount(props: Partial<React.ComponentProps<typeof TranslationEditor>> = {}) {
  const onMain = vi.fn(async () => {});
  const onClose = vi.fn();
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Harness>
          <TranslationEditor seed={{ id: null, manifest: manifest() }} breadcrumb={["Settings", "Appearance", "Language"]} mainLabel="Install" onMain={onMain} onClose={onClose} {...props} />
        </Harness>
      </I18nextProvider>,
    );
  });
  return { onMain, onClose };
}

const q = <T extends Element = HTMLElement>(sel: string) => document.body.querySelector<T>(sel);
const buttons = () => [...document.body.querySelectorAll("button")];
const button = (text: string | RegExp) => buttons().find((b) => (typeof text === "string" ? b.textContent === text : text.test(b.textContent ?? ""))) as HTMLButtonElement;
const labelled = (label: string) => document.body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const click = (el: Element | undefined | null) => act(async () => { el!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });

async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
}

async function openKey(key: string) {
  await type(q<HTMLInputElement>(".tr-search")!, key);
  await click([...document.body.querySelectorAll(".tr-key")].find((r) => r.textContent?.startsWith(key)));
}

const field = () => q<HTMLTextAreaElement>(".tr-field textarea")!;
const saveNext = () => button(/Save and next/);

describe("TranslationEditor layout", () => {
  it("shows the breadcrumb, the pack name with its coverage, the areas with the locked one, and the filters", async () => {
    await mount({ seed: { id: null, manifest: manifest({ "modal.cancel": "Annulla" }) } });
    expect(q(".tr-crumb")!.textContent).toBe("Settings › Appearance › Language");
    expect(q("h1")!.textContent).toMatch(/^Sardu · 0% translated$/);
    const nav = q(".tr-nav")!.textContent!;
    for (const area of ["Chat and messages", "Voice and video", "Settings", "Hub settings", "Welcome and joining", "Forums and events", "Security and recovery"]) {
      expect(nav).toContain(area);
    }
    expect(q(".tr-nav-lock")!.textContent).toBe("locked");
    expect(nav).toContain("To translate");
    expect(nav).toContain("Invalid");
    expect(button("Install")).toBeTruthy();
    expect(button("Export .json")).toBeTruthy();
    expect(button("Import")).toBeTruthy();
  });

  it("names the filter after the release and lists the keys the pack was not made against", async () => {
    await mount();
    expect(q(".tr-nav")!.textContent).toContain("New since 0.10");
    await click(button(/New since/));
    const rows = [...document.body.querySelectorAll(".tr-key")];
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain(NEW_KEY);
  });

  it("shows nothing new for a pack made against the whole catalogue", async () => {
    await mount({ seed: { id: null, manifest: { ...manifest(), source_keys: TRANSLATABLE_KEYS } } });
    expect(button(/New since/).textContent).toBe("New since 0.100");
  });

  it("saves the known keys still untranslated: a translated one leaves the list, a new one is not added", async () => {
    const { onMain } = await mount();
    await openKey("modal.cancel");
    await type(field(), "Annulla");
    await click(button("Install"));
    const saved = (onMain.mock.calls[0] as unknown as [LangManifest])[0];
    expect(saved.source_keys).toEqual(TRANSLATABLE_KEYS.slice(0, -1).filter((k) => k !== "modal.cancel"));
  });

  it("does not list a new key even once it is translated", async () => {
    const { onMain } = await mount();
    await openKey(NEW_KEY);
    await type(field(), "Lassa");
    await click(button("Install"));
    expect((onMain.mock.calls[0] as unknown as [LangManifest])[0].source_keys).toEqual(TRANSLATABLE_KEYS.slice(0, -1));
  });

  it("puts a known key back in the list when it is taken back to English", async () => {
    const seed = { id: null, manifest: { ...manifest({ "modal.cancel": "Annulla" }), source_keys: [] } };
    const { onMain } = await mount({ seed });
    await openKey("modal.cancel");
    await click(button("Back to English"));
    await click(button("Install"));
    expect((onMain.mock.calls[0] as unknown as [LangManifest])[0].source_keys).toEqual(["modal.cancel"]);
  });

  it("disables the new-keys filter with the reason when the pack records no source keys", async () => {
    await mount({ seed: { id: null, manifest: { ...manifest(), source_keys: undefined } } });
    const filter = button(/New keys/);
    expect(filter.disabled).toBe(true);
    expect(filter.title).toMatch(/does not say which keys/);
  });

  it("counts coverage per area from valid translations only", async () => {
    await mount({ seed: { id: null, manifest: manifest({ "voice.join": "Intra", [KEY]: "Bessire dae {canale}?" }) } });
    const voice = [...document.body.querySelectorAll(".tr-nav-item")].find((b) => b.textContent?.startsWith("Voice and video"))!;
    expect(voice.querySelector(".tr-mono")!.textContent).not.toBe("0%");
    const hub = [...document.body.querySelectorAll(".tr-nav-item")].find((b) => b.textContent?.startsWith("Hub settings"))!;
    expect(hub.querySelector(".tr-mono")!.textContent).toBe("0%");
    const invalid = [...document.body.querySelectorAll(".tr-nav-item")].find((b) => b.textContent?.startsWith("Invalid"))!;
    expect(invalid.querySelector(".tr-count")!.textContent).toBe("1");
  });
});

describe("the live check", () => {
  it("names a missing placeholder, a wrong one with a fix, and blocks Save and next with the reason", async () => {
    await mount();
    await openKey(KEY);
    await type(field(), "Bessire dae {canale}?");
    const text = q(".tr-check")!.textContent!;
    expect(text).toContain("The text reads fine (valid ICU)");
    expect(text).toContain("{channel} is missing");
    expect(text).toContain("{canale} is not in the English.");
    expect(saveNext().disabled).toBe(true);
    expect(saveNext().getAttribute("aria-describedby")).toBe("tr-why");
    expect(q("#tr-why")!.textContent).toBe("Fix the placeholders first");
    expect(q(".tr-field")!.className).toContain("invalid");
    expect(q(".tr-wrong")!.textContent).toBe("{canale}");
    expect(q(".tr-sample")!.textContent).toContain("channel = «Hangar»");

    await click(button("Did you mean {channel}?"));
    expect(field().value).toBe("Bessire dae {channel}?");
    expect(saveNext().disabled).toBe(false);
    expect(q("#tr-why")).toBeNull();
    expect(q(".tr-sample")!.textContent).toContain("Bessire dae Hangar?");
  });

  it("inserts a placeholder from its button", async () => {
    await mount();
    await openKey(KEY);
    await type(field(), "Bessire dae ?");
    field().setSelectionRange(12, 12);
    await click(button("{channel}"));
    expect(field().value).toBe("Bessire dae {channel}?");
  });

  it("marks the English placeholders", async () => {
    await mount();
    await openKey(KEY);
    expect(q(".tr-english .tr-ph")!.textContent).toBe("{channel}");
  });

  it("Save draft keeps an invalid translation among the invalid ones", async () => {
    await mount();
    await openKey(KEY);
    await type(field(), "Bessire dae {canale}?");
    await click(button("Save draft"));
    await click(button(/^Invalid/));
    expect([...document.body.querySelectorAll(".tr-key")].map((r) => r.querySelector(".tr-key-name")!.textContent)).toEqual([KEY]);
    expect(q(".tr-key")!.textContent).toContain("not valid");
  });

  it("Save and next stores a valid translation and moves to the next key", async () => {
    await mount();
    await click(button(/^Voice and video/));
    const first = q(".tr-panel-key")!.textContent!;
    await type(field(), "Annulla");
    await click(saveNext());
    expect(q(".tr-panel-key")!.textContent).not.toBe(first);
    await click(button(/^To translate/));
    expect([...document.body.querySelectorAll(".tr-key-name")].map((n) => n.textContent)).not.toContain(first);
  });

  it("Back to English empties the translation", async () => {
    await mount({ seed: { id: null, manifest: manifest({ "modal.cancel": "Annulla" }) } });
    await openKey("modal.cancel");
    expect(field().value).toBe("Annulla");
    await click(button("Back to English"));
    expect(field().value).toBe("");
  });
});

describe("locked keys", () => {
  it("are listed read-only: no field, no save buttons", async () => {
    await mount();
    await click(button(/^Security and recovery/));
    await click(document.body.querySelector(".tr-key"));
    expect(q(".tr-locked")!.textContent).toContain("always comes from the official catalogue");
    expect(field()).toBeNull();
    expect(button("Save draft")).toBeUndefined();
    expect(button(/Save and next/)).toBeUndefined();
    await openKey(LOCKED);
    expect(field()).toBeNull();
  });
});

describe("leaving with unsaved work", () => {
  it("closes at once when nothing changed", async () => {
    const { onClose } = await mount();
    await click(labelled("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks first, keeps editing on Cancel, discards on Discard", async () => {
    const { onClose } = await mount();
    await openKey("modal.cancel");
    await type(field(), "Annulla");
    await click(labelled("Close"));
    expect(onClose).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Discard the changes to Sardu?");
    expect(document.body.textContent).toContain("1 key changed and is not saved yet.");
    await click(button("Cancel"));
    expect(onClose).not.toHaveBeenCalled();
    expect(field().value).toBe("Annulla");
    await click(labelled("Close"));
    await click(button("Discard"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Escape asks the same question", async () => {
    const { onClose } = await mount();
    await openKey("modal.cancel");
    await type(field(), "Annulla");
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(document.body.textContent).toContain("Discard the changes to Sardu?");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("makes the settings shell refuse to leave while work is unsaved, and not otherwise", async () => {
    await mount();
    expect(refuseLeave()).toBe(false);
    await openKey("modal.cancel");
    await type(field(), "Annulla");
    expect(refuseLeave()).toBe(true);
  });

  it("is not unsaved once the main button stored it", async () => {
    const { onMain, onClose } = await mount();
    await openKey("modal.cancel");
    await type(field(), "Annulla");
    await click(button("Install"));
    expect(onMain).toHaveBeenCalledTimes(1);
    expect((onMain.mock.calls[0] as unknown as [LangManifest])[0].strings).toEqual({ "modal.cancel": "Annulla" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("the main button", () => {
  it("sends drafts too, so work in progress is not lost, and shows a failure without closing", async () => {
    const onMain = vi.fn(async () => { throw new Error("The hub refused"); });
    const { onClose } = await mount({ onMain });
    await openKey(KEY);
    await type(field(), "Bessire dae {canale}?");
    await click(button("Install"));
    expect((onMain.mock.calls[0] as unknown as [LangManifest])[0].strings[KEY]).toBe("Bessire dae {canale}?");
    expect(q('[role="alert"]')!.textContent).toBe("The hub refused");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("is labelled by the side that opened the editor", async () => {
    await mount({ mainLabel: "Publish to the hub" });
    expect(button("Publish to the hub")).toBeTruthy();
  });
});

describe("the context note of a key", () => {
  it("shows the note under the English source, and nothing for a key without one", async () => {
    await mount();
    await openKey(KEY);
    const note = q(".tr-context")!;
    expect(note.textContent).toBe("Title of the confirmation shown before joining a voice channel that belongs to an allied hub.");
    expect(note.previousElementSibling!.className).toBe("tr-english");

    await openKey("modal.cancel");
    expect(q(".tr-context")).toBeNull();
  });

  it("adds what the placeholder stands for after the missing-placeholder check", async () => {
    await mount();
    await openKey(KEY);
    await type(field(), "Bessire dae?");
    const missing = [...document.body.querySelectorAll(".tr-check li")].find((li) => li.textContent?.includes("{channel} is missing"))!;
    expect(missing.textContent).toContain("name of the voice channel");
  });

  it("adds nothing to a missing placeholder that has no note", async () => {
    await mount();
    await openKey("channel.search.count");
    await type(field(), "Agiunghe");
    const missing = [...document.body.querySelectorAll(".tr-check li")].find((li) => li.textContent?.includes("{count} is missing"))!;
    expect(missing.querySelector(".tr-muted")?.textContent).toBe(" · number of messages found");
    await openKey("modal.cancel");
    await type(field(), "Annulla {x}");
    expect([...document.body.querySelectorAll(".tr-check li")].every((li) => !li.querySelector(".tr-muted"))).toBe(true);
  });
});
