// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TRANSLATABLE_KEYS } from "@wavvon/i18n";
import { initI18n } from "../../../../../i18n/i18n";
import type { LangManifest } from "../../../languages/langPack";
import { NewTranslationDialog } from "../NewTranslationDialog";
import { button, choose, click, labelled, mounter, pick, q, type, until } from "./helpers";

const m = mounter();
beforeAll(async () => { await initI18n("en"); });
beforeEach(m.setup);
afterEach(m.teardown);

const packManifest: LangManifest = { format: "wavvon.lang", version: 1, code: "fur", name: "Furlan", client_version: "0.9.0", strings: { "modal.cancel": "Mole" } };

const OTHER = TRANSLATABLE_KEYS.find((k) => k !== "modal.cancel")!;

async function mount(over: Partial<React.ComponentProps<typeof NewTranslationDialog>> = {}) {
  const onOpen = vi.fn();
  const onCancel = vi.fn();
  await m.render(
    <NewTranslationDialog
      packs={[{ id: "p1", label: "Furlan", percent: 41 }]}
      loadPack={async () => packManifest}
      clientVersion="0.10.0"
      onCancel={onCancel}
      onOpen={onOpen}
      {...over}
    />,
  );
  return { onOpen, onCancel };
}

const nameField = () => q<HTMLInputElement>(".tr-dialog-names input:not(.tr-mono-input)")!;
const codeField = () => q<HTMLInputElement>(".tr-mono-input")!;
const open = () => button("Open the editor");
const seedOf = (fn: ReturnType<typeof vi.fn>) => (fn.mock.calls[0] as [{ id: string | null; manifest: LangManifest }])[0];

describe("Nuova traduzione", () => {
  it("asks for the name, the code and what to start from", async () => {
    await mount();
    const text = q(".tr-dialog")!.textContent!;
    for (const s of ["Language name", "Code", "Start from", "Empty", "An app language", "A pack you have", "A file", "Choose…"]) expect(text).toContain(s);
    expect(button("Cancel")).toBeTruthy();
  });

  it("does not open until the name and a real BCP-47 code are given", async () => {
    await mount();
    expect(open().disabled).toBe(true);
    await type(nameField(), "Sardu");
    expect(open().disabled).toBe(true);
    await type(codeField(), "not a tag!");
    expect(open().disabled).toBe(true);
    await type(codeField(), "SC");
    expect(open().disabled).toBe(false);
  });

  it("starts empty: no strings, the client's own version", async () => {
    const { onOpen } = await mount();
    await type(nameField(), "Sardu");
    await type(codeField(), "sc");
    await click(open());
    await until(() => onOpen.mock.calls.length > 0);
    expect(seedOf(onOpen)).toEqual({ id: null, manifest: { format: "wavvon.lang", version: 1, code: "sc", name: "Sardu", client_version: "0.10.0", source_keys: TRANSLATABLE_KEYS, strings: {} } });
  });

  it("starts from an app language: its catalogue, without locked keys", async () => {
    const { onOpen } = await mount();
    await type(nameField(), "Italiano svizzero");
    await type(codeField(), "it-ch");
    await choose(labelled("An app language") as HTMLSelectElement, "it");
    await click(open());
    await until(() => onOpen.mock.calls.length > 0);
    const { manifest } = seedOf(onOpen);
    expect(manifest.code).toBe("it-CH");
    expect(manifest.strings["modal.cancel"]).toBe("Annulla");
    expect(Object.keys(manifest.strings).some((k) => k.startsWith("recovery."))).toBe(false);
    expect(manifest.client_version).toBe("0.10.0");
    expect(manifest.source_keys).toEqual(TRANSLATABLE_KEYS.filter((k) => !manifest.strings[k]));
  });

  it("starts from a pack you have: its strings and the version it was made for", async () => {
    const { onOpen } = await mount();
    await type(nameField(), "Furlan 2");
    await type(codeField(), "fur");
    await choose(labelled("A pack you have") as HTMLSelectElement, "p1");
    expect(q(".tr-dialog")!.textContent).toContain("Furlan 41%");
    await click(open());
    await until(() => onOpen.mock.calls.length > 0);
    expect(seedOf(onOpen).manifest).toMatchObject({ name: "Furlan 2", client_version: "0.9.0", strings: { "modal.cancel": "Mole" } });
  });

  it("a pack you have hands on its untranslated source keys", async () => {
    const { onOpen } = await mount({ loadPack: async () => ({ ...packManifest, source_keys: ["modal.cancel", OTHER] }) });
    await type(nameField(), "Furlan 2");
    await type(codeField(), "fur");
    await choose(labelled("A pack you have") as HTMLSelectElement, "p1");
    await click(open());
    await until(() => onOpen.mock.calls.length > 0);
    expect(seedOf(onOpen).manifest.source_keys).toEqual([OTHER]);
  });

  it("a pack you have without source keys hands on none", async () => {
    const { onOpen } = await mount();
    await type(nameField(), "Furlan 2");
    await type(codeField(), "fur");
    await choose(labelled("A pack you have") as HTMLSelectElement, "p1");
    await click(open());
    await until(() => onOpen.mock.calls.length > 0);
    expect(seedOf(onOpen).manifest.source_keys).toBeUndefined();
  });

  it("shows the pack choice disabled, with the reason, when there is none", async () => {
    await mount({ packs: [] });
    const radio = q<HTMLInputElement>('input[type="radio"]:disabled')!;
    expect(radio).toBeTruthy();
    expect(q(".tr-dialog")!.textContent).toContain("No pack to start from.");
  });

  it("starts from a plain .json file, filling the name and code it names", async () => {
    const { onOpen } = await mount();
    const json = JSON.stringify({ format: "wavvon.lang", version: 1, code: "sc", name: "Sardu", client_version: "0.8.0", strings: { "modal.cancel": "Lassa" } });
    await pick(labelled("A file") as HTMLInputElement, new File([json], "sc.json", { type: "application/json" }));
    expect(nameField().value).toBe("Sardu");
    expect(codeField().value).toBe("sc");
    expect(q(".tr-dialog")!.textContent).toContain("sc.json");
    await click(open());
    await until(() => onOpen.mock.calls.length > 0);
    expect(seedOf(onOpen).manifest).toMatchObject({ strings: { "modal.cancel": "Lassa" }, client_version: "0.8.0" });
  });

  it("names a broken file and does not start from it", async () => {
    await mount();
    await pick(labelled("A file") as HTMLInputElement, new File(["{ nope"], "bad.json"));
    expect(q('[role="alert"]')!.textContent).toMatch(/neither a .wavvonlang package nor a lang.json/);
    await type(nameField(), "Sardu");
    await type(codeField(), "sc");
    expect(open().disabled).toBe(false);
    await click(q('.tr-start:last-of-type input'));
    expect(open().disabled).toBe(true);
  });

  it("warns on the hub side that an existing pack for the code is replaced", async () => {
    await mount({ taken: { sc: "Sardu" } });
    await type(codeField(), "sc");
    expect(q(".tr-dialog-note")!.textContent).toBe("The hub already has a pack for sc, Sardu: publishing replaces it.");
  });

  it("Cancel closes without opening", async () => {
    const { onOpen, onCancel } = await mount();
    await click(button("Cancel"));
    expect(onCancel).toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });
});
