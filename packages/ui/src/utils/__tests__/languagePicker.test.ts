import { describe, expect, it } from "vitest";
import { addLanguage, fold, languageOptions, matchLanguages } from "../languagePicker";

const codes = (q: string, ui: string, chosen: string[] = []) =>
  matchLanguages(q, languageOptions(ui), chosen).map((o) => o.code);

describe("languagePicker", () => {
  it("finds a language by the start of its localized name", () => {
    expect(codes("ita", "en")[0]).toBe("it");
    expect(codes("ita", "it")[0]).toBe("it");
  });

  it("matches the English name from a non-English UI", () => {
    expect(codes("ingl", "it")[0]).toBe("en");
    expect(codes("german", "it")).toContain("de");
  });

  it("matches the code, case-insensitively, regional variants included", () => {
    expect(codes("pt-br", "en")).toContain("pt-BR");
    expect(codes("PT-BR", "en")[0]).toBe("pt-BR");
  });

  it("ignores accents on both sides", () => {
    expect(fold("Español")).toBe("espanol");
    expect(codes("espanol", "es")[0]).toBe("es");
    expect(codes("Francais", "fr")[0]).toBe("fr");
  });

  it("leaves out chosen languages, whatever their casing", () => {
    expect(codes("ita", "en", ["it"])).not.toContain("it");
    expect(codes("pt", "en", ["pt-br"])).not.toContain("pt-BR");
  });

  it("suggests nothing for an empty query or nonsense", () => {
    expect(codes("", "en")).toEqual([]);
    expect(codes("zzzzqq", "en")).toEqual([]);
  });

  it("only offers codes the hub accepts", () => {
    for (const o of languageOptions("en")) expect(o.code).toMatch(/^[A-Za-z0-9-]{2,8}$/);
  });

  it("stops at five and refuses duplicates", () => {
    let chosen: string[] = [];
    for (const c of ["it", "en", "es", "de", "fr", "pt"]) chosen = addLanguage(chosen, c);
    expect(chosen).toEqual(["it", "en", "es", "de", "fr"]);
    expect(addLanguage(["it"], "IT")).toEqual(["it"]);
  });
});
