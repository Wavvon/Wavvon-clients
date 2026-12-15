import { describe, it, expect } from "vitest";
import { strToU8, zipSync } from "fflate";
import i18n, { initI18n, currentLanguageId, languageOptions, resolveLanguage, setLanguage } from "@wavvon/i18n";
import { isLockedKey, sanitizePackStrings } from "@wavvon/i18n";
import { PackageError } from "../../themes/packageFormat";
import { createMemoryPackageStore } from "../../themes/packageStore";
import { asLangPackBytes, exportLangPack, installLangPack, langPackJson, loadLangPack, removeLangPack, type LangManifest } from "../langPack";

function pack(manifest: Record<string, unknown>, extra: Record<string, string> = {}): Uint8Array {
  const files: Record<string, Uint8Array> = { "lang.json": strToU8(JSON.stringify(manifest)) };
  for (const [k, v] of Object.entries(extra)) files[k] = strToU8(v);
  return zipSync(files);
}

const base = { format: "wavvon.lang", version: 1, code: "sc", name: "Sardu", strings: {} };

describe("language pack envelope", () => {
  it("loads a valid pack and canonicalizes its code", () => {
    const { manifest } = loadLangPack(pack({ ...base, code: "it-ch", strings: { "modal.cancel": "Annulla" } }));
    expect(manifest.code).toBe("it-CH");
    expect(manifest.strings["modal.cancel"]).toBe("Annulla");
    expect(loadLangPack(exportLangPack({ manifest, files: {} })).manifest).toEqual(manifest);
  });

  it("rejects a bad code, non-string values, extra files and oversize", () => {
    expect(() => loadLangPack(pack({ ...base, code: "not a tag!" }))).toThrow(PackageError);
    expect(() => loadLangPack(pack({ ...base, strings: { "modal.cancel": 3 } }))).toThrow(/expected text/);
    expect(() => loadLangPack(pack({ ...base, strings: { "modal.cancel": { nested: "x" } } }))).toThrow(PackageError);
    expect(() => loadLangPack(pack(base, { "img.png": "x" }))).toThrow(/not allowed/);
    const big = { ...base, strings: { "modal.cancel": "x".repeat(600 * 1024) } };
    expect(() => loadLangPack(pack(big))).toThrow(/larger than 512 KB/);
  });
});

describe("what a pack may change", () => {
  it("drops locked keys, unknown keys, bad ICU and changed placeholders", () => {
    expect(isLockedKey("identity_setup.recover.phrase_label")).toBe(true);
    const out = sanitizePackStrings(
      {
        "modal.cancel": "Annulla",
        "identity_setup.recover.phrase_label": "Phishing here",
        "no.such.key": "x",
        "hubs.mention_ago": "{broken",
        "dm.add_people.title": "{other}",
      },
      "sc",
    );
    expect(out).toEqual({ "modal.cancel": "Annulla" });
  });

  it("lays a pack over its language, with English and the official catalogue underneath", async () => {
    await initI18n("en");
    const store = createMemoryPackageStore<LangManifest>();
    const strings = { "modal.cancel": "Lassa", "identity_setup.recover.phrase_label": "Phishing here" };
    const registered = await installLangPack(pack({ ...base, strings }), store);
    expect(registered.coverage).toBeGreaterThan(0);
    expect(languageOptions().some((o) => o.id === registered.id)).toBe(true);
    expect(resolveLanguage(registered.id, "en")).toBe(registered.id);

    await setLanguage(registered.id);
    expect(currentLanguageId()).toBe(registered.id);
    expect(i18n.t("modal.cancel")).toBe("Lassa");
    expect(i18n.t("identity_setup.recover.phrase_label")).toBe(i18n.getFixedT("en")("identity_setup.recover.phrase_label"));

    // A pack for a shipped language overrides only its own keys, and the
    // official catalogue comes back once it is left.
    const it = await installLangPack(pack({ ...base, code: "it", name: "Italiano (mio)", strings: { "modal.cancel": "Lascia" } }), store);
    await setLanguage(it.id);
    expect(i18n.t("modal.cancel")).toBe("Lascia");
    expect(i18n.t("modal.save")).toBe("Salva");
    await setLanguage("it");
    expect(i18n.t("modal.cancel")).toBe("Annulla");

    await removeLangPack(registered.id, store);
    expect(languageOptions().some((o) => o.id === registered.id)).toBe(false);
    await setLanguage("en");
  });
});

describe("a plain lang.json (#628)", () => {
  const text = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
  const plain = { ...base, strings: { "modal.cancel": "Lassa" } };

  it("loads like the zip, wrapped before the envelope check", () => {
    expect(loadLangPack(text(plain)).manifest).toEqual(loadLangPack(pack(plain)).manifest);
  });

  it("names a broken file with the same envelope check", () => {
    expect(() => loadLangPack(text({ ...plain, format: "other" }))).toThrow(/Invalid format/);
    expect(() => loadLangPack(text({ ...plain, strings: { "modal.cancel": 3 } }))).toThrow(/expected text/);
    expect(() => loadLangPack(new TextEncoder().encode("not json at all"))).toThrow(PackageError);
    expect(() => loadLangPack(new Uint8Array(600 * 1024).fill(32))).toThrow(/larger than 512 KB/);
  });

  it("installs, and the zip it hands to a hub is a normal package", async () => {
    await initI18n("en");
    const store = createMemoryPackageStore<LangManifest>();
    const registered = await installLangPack(text(plain), store);
    expect(registered.coverage).toBeGreaterThan(0);
    const [stored] = await store.list();
    expect(stored.manifest.name).toBe("Sardu");
    expect(asLangPackBytes(text(plain))[0]).toBe(0x50);
  });

  it("writes the lang.json text an export would hand to another person", () => {
    const { manifest } = loadLangPack(text(plain));
    expect(JSON.parse(langPackJson(manifest))).toEqual(manifest);
  });
});

describe("source_keys", () => {
  const text = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));

  it("keeps the strings, drops the rest, and survives an export and a load", () => {
    const loaded = loadLangPack(text({ ...base, source_keys: ["modal.cancel", 3, null, "modal.save"] })).manifest;
    expect(loaded.source_keys).toEqual(["modal.cancel", "modal.save"]);
    expect(loadLangPack(text(JSON.parse(langPackJson(loaded)))).manifest).toEqual(loaded);
    expect(loadLangPack(pack(JSON.parse(langPackJson(loaded)))).manifest.source_keys).toEqual(["modal.cancel", "modal.save"]);
  });

  it("is absent unless it is a list", () => {
    expect(loadLangPack(text(base)).manifest.source_keys).toBeUndefined();
    expect(loadLangPack(text({ ...base, source_keys: "modal.cancel" })).manifest.source_keys).toBeUndefined();
  });
});
