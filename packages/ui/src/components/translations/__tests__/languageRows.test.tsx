// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { initI18n, languageOptions, unregisterLanguagePack, type LanguageOption } from "@wavvon/i18n";
import { createMemoryPackageStore } from "../../../themes/packageStore";
import { loadLangPack, type LangManifest, type LanguageStore, type StoredLangPack } from "../../../languages/langPack";
import { LanguageCard } from "../../settings/appearance/LanguageCard";
import { HubLanguagesCard } from "../../admin/HubLanguagesCard";
import type { HubLanguagesActions } from "../../admin/HubThemeLanguagesPage";
import { button, choose, click, labelled, mounter, q, qa, settle, type, until } from "./helpers";

const m = mounter();
beforeAll(async () => { await initI18n("en"); });
beforeEach(m.setup);
afterEach(() => {
  m.teardown();
  for (const o of languageOptions()) if (o.source) unregisterLanguagePack(o.id);
});

const sardu: LangManifest = { format: "wavvon.lang", version: 1, code: "sc", name: "Sardu", client_version: "0.10.0", strings: { "modal.cancel": "Lassa" } };

async function store(...packs: StoredLangPack[]): Promise<LanguageStore> {
  const s = createMemoryPackageStore<LangManifest>() as LanguageStore;
  for (const p of packs) await s.put(p);
  return s;
}

const option = (id: string, label: string): LanguageOption => ({ id, label, coverage: 0.5, source: "user" });
const rowNames = () => qa(".vs-row-title").map((n) => n.textContent);
const typeKey = async (key: string, text: string) => {
  await type(q<HTMLInputElement>(".tr-search")!, key);
  await click(qa(".tr-key").find((r) => r.textContent?.startsWith(key)));
  await type(q<HTMLTextAreaElement>(".tr-field textarea")!, text);
};

describe("Settings > Aspetto > Lingua", () => {
  async function mountCard(s: LanguageStore, extra: Partial<React.ComponentProps<typeof LanguageCard>> = {}) {
    const onInstalled = vi.fn();
    const onRemoved = vi.fn();
    const options = [{ id: "en", label: "English" }, option("a", "Sardu"), option("b", "Lingua sarda logudorese")];
    await m.render(<LanguageCard options={options} value="en" onChange={() => {}} onInstalled={onInstalled} onRemoved={onRemoved} clientVersion="0.10.0" store={s} {...extra} />);
    await settle();
    return { onInstalled, onRemoved };
  }

  const packs = async () => store(
    { id: "a", manifest: sardu, files: {}, origin: "made", savedAt: Date.UTC(2026, 11, 3, 12) },
    { id: "b", manifest: { ...sardu, code: "sro", name: "Lingua sarda logudorese" }, files: {} },
  );

  it("lists each installed pack with its coverage and origin, Modifica and the menu, then + Nuova traduzione", async () => {
    await mountCard(await packs());
    expect(rowNames()).toEqual(["App language", "Sardu", "Lingua sarda logudorese", "Languages by others"]);
    const desc = qa(".vs-row-desc").map((n) => n.textContent);
    expect(desc[0]).toMatch(/^50% · made by you, on (3 December|December 3)$/);
    expect(desc[1]).toBe("50% · installed from file");
    expect(qa("button").filter((b) => b.textContent === "Edit")).toHaveLength(2);
    expect(qa(".wg-more")).toHaveLength(2);
    expect(button("+ New translation")).toBeTruthy();
  });

  it("the entry to other people's languages is disabled with the reason when there is no directory", async () => {
    await mountCard(await packs());
    expect((button("Browse languages ›") as HTMLButtonElement).disabled).toBe(true);
    expect(document.body.textContent).toContain("The public directory is not available yet");
  });

  it("the entry opens the gallery when a directory is configured", async () => {
    const onBrowse = vi.fn();
    await mountCard(await packs(), { onBrowse });
    await click(button("Browse languages ›"));
    expect(onBrowse).toHaveBeenCalledTimes(1);
  });

  it("the menu exports and removes, and removing asks first", async () => {
    const { onRemoved } = await mountCard(await packs());
    await click(qa(".wg-more")[0]);
    const items = qa('[role="menuitem"]').map((i) => i.textContent);
    expect(items).toEqual(["Export", "Remove"]);
    await click(qa('[role="menuitem"]')[1]);
    expect(document.body.textContent).toContain("Remove Sardu from this device?");
    await click(button("Cancel"));
    expect(onRemoved).not.toHaveBeenCalled();
    await click(qa(".wg-more")[0]);
    await click(qa('[role="menuitem"]')[1]);
    await click(qa(".confirm-modal-actions button").find((b) => b.textContent === "Remove"));
    await settle();
    expect(onRemoved).toHaveBeenCalledWith("a");
  });

  it("Modifica opens the editor straight on the pack, and Installa replaces it in place", async () => {
    const s = await packs();
    const { onInstalled } = await mountCard(s);
    await click(qa("button").find((b) => b.textContent === "Edit"));
    await until(() => q("h1"));
    expect(q(".tr-crumb")!.textContent).toBe("Settings › Appearance › Language");
    expect(q("h1")!.textContent).toContain("Sardu");
    await typeKey("modal.close", "Serra");
    await click(button("Install"));
    await until(() => !q(".tr-editor"));
    const stored = (await s.list()).find((p) => p.id === "a")!;
    expect(stored.manifest.strings).toEqual({ "modal.cancel": "Lassa", "modal.close": "Serra" });
    expect(stored.origin).toBe("made");
    expect(await s.list()).toHaveLength(2);
    expect(onInstalled).not.toHaveBeenCalled();
    expect(q(".tr-editor")).toBeNull();
  });

  it("+ Nuova traduzione from an app language installs a new pack, marked as made here, and selects it", async () => {
    const s = await store();
    const { onInstalled } = await mountCard(s);
    await click(button("+ New translation"));
    await type(q<HTMLInputElement>(".tr-dialog-names input:not(.tr-mono-input)")!, "Italiano svizzero");
    await type(q<HTMLInputElement>(".tr-mono-input")!, "it-CH");
    await choose(labelled("An app language") as HTMLSelectElement, "it");
    await click(button("Open the editor"));
    await until(() => q("h1"));
    expect(q("h1")!.textContent).toMatch(/^Italiano svizzero · \d+% translated$/);
    await click(button("Install"));
    await until(() => !q(".tr-editor"));
    const [only] = await s.list();
    expect(only.manifest).toMatchObject({ code: "it-CH", name: "Italiano svizzero" });
    expect(only.manifest.strings["modal.cancel"]).toBe("Annulla");
    expect(only.origin).toBe("made");
    expect(onInstalled).toHaveBeenCalledWith(only.id);
  });

  it("closing the editor with unsaved work asks, and nothing is stored", async () => {
    const s = await packs();
    await mountCard(s);
    await click(qa("button").find((b) => b.textContent === "Edit"));
    await until(() => q("h1"));
    await typeKey("modal.close", "Serra");
    await click(labelled("Close"));
    expect(document.body.textContent).toContain("Discard the changes to Sardu?");
    await click(button("Discard"));
    expect(q(".tr-editor")).toBeNull();
    expect((await s.list()).find((p) => p.id === "a")!.manifest.strings).toEqual({ "modal.cancel": "Lassa" });
  });
});

describe("Hub > Tema e lingue > Traduzioni dell'hub", () => {
  const zip = (manifest: LangManifest) => zipSync({ "lang.json": strToU8(JSON.stringify(manifest)) });

  function fakeHub(initial: LangManifest[]) {
    const bytes = new Map<string, Uint8Array>();
    let list = initial.map((man, i) => ({ code: man.code, name: man.name, sha256: `sha${i}` }));
    initial.forEach((man, i) => bytes.set(`sha${i}`, zip(man)));
    const actions: HubLanguagesActions = {
      list: vi.fn(async () => ({ packs: list })),
      fetch: vi.fn(async (sha) => bytes.get(sha)!),
      upload: vi.fn(async (b) => {
        const { manifest } = loadLangPack(b);
        const sha = `sha-${manifest.code}-${list.length}-${b.length}`;
        list = [...list.filter((p) => p.code !== manifest.code), { code: manifest.code, name: manifest.name, sha256: sha }];
        bytes.set(sha, b);
      }),
      remove: vi.fn(async (sha) => { list = list.filter((p) => p.sha256 !== sha); }),
    };
    return actions;
  }

  async function mountHub(actions: HubLanguagesActions) {
    await m.render(<HubLanguagesCard actions={actions} clientVersion="0.10.0" />);
    await settle();
  }

  it("lists the hub's packs: coverage, uploaded by you, Modifica, the menu, + Nuova traduzione, and no upload link", async () => {
    await mountHub(fakeHub([sardu]));
    expect(rowNames()).toEqual(["Sardu"]);
    expect(q(".vs-row-desc")!.textContent).toMatch(/^\d+% · pack uploaded by you$/);
    expect(button("Edit")).toBeTruthy();
    expect(button("+ New translation")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Upload a language pack");
    await click(q(".wg-more"));
    expect(qa('[role="menuitem"]').map((i) => i.textContent)).toEqual(["Export", "Take off the hub"]);
  });

  it("Modifica fetches the pack and Pubblica replaces the hub's copy of that pack", async () => {
    const hub = fakeHub([sardu, { ...sardu, code: "fur", name: "Furlan" }]);
    await mountHub(hub);
    await click(qa("button").filter((b) => b.textContent === "Edit")[0]);
    await until(() => q("h1"));
    expect(hub.fetch).toHaveBeenCalledWith("sha0");
    expect(q("h1")!.textContent).toContain("Sardu");
    expect(q(".tr-crumb")!.textContent).toBe("Theme and languages › Hub translations");
    await typeKey("modal.close", "Serra");
    await click(button("Publish to the hub"));
    await until(() => !q(".tr-editor"));
    expect(hub.upload).toHaveBeenCalledTimes(1);
    const sent = loadLangPack((hub.upload as ReturnType<typeof vi.fn>).mock.calls[0][0] as Uint8Array).manifest;
    expect(sent.strings).toEqual({ "modal.cancel": "Lassa", "modal.close": "Serra" });
    expect(sent.code).toBe("sc");
    expect(rowNames()).toEqual(["Furlan", "Sardu"]);
    expect(q(".tr-editor")).toBeNull();
  });

  it("Togli asks, then removes by hash", async () => {
    const hub = fakeHub([sardu]);
    await mountHub(hub);
    await click(q(".wg-more"));
    await click(qa('[role="menuitem"]')[1]);
    expect(document.body.textContent).toContain("Take Sardu off the hub?");
    await click(qa(".confirm-modal-actions button").find((b) => b.textContent === "Take off"));
    await until(() => (hub.remove as ReturnType<typeof vi.fn>).mock.calls.length > 0);
    await settle();
    expect(hub.remove).toHaveBeenCalledWith("sha0");
    expect(rowNames()).toEqual([]);
  });

  it("a new translation can start from a pack the hub has, and warns when its code would replace one", async () => {
    const hub = fakeHub([sardu]);
    await mountHub(hub);
    await click(button("+ New translation"));
    await type(q<HTMLInputElement>(".tr-mono-input")!, "sc");
    expect(q(".tr-dialog-note")!.textContent).toContain("publishing replaces it");
    await type(q<HTMLInputElement>(".tr-dialog-names input:not(.tr-mono-input)")!, "Sardu 2");
    await choose(labelled("A pack you have") as HTMLSelectElement, "sha0");
    await click(button("Open the editor"));
    await until(() => q("h1"));
    expect(q("h1")!.textContent).toContain("Sardu 2");
  });
});
