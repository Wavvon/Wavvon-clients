import { describe, expect, it } from "vitest";
import { argNames, checkTranslation, isLockedKey, keysAddedSince, sampleRender, sanitizePackStrings, TRANSLATABLE_KEYS, ENGLISH, type KeyHistory } from "@wavvon/i18n";
import {
  analyze, applyFix, areaOf, areaStats, filterCounts, insertAt, keysInView, keysOfArea, segments, suggestFixes,
} from "../translationModel";

const CHANNEL_KEY = "alliance.voice.confirm.title";
const PLURAL_KEY = "message.unread.bar";
const LOCKED_KEY = "recovery.queue.empty";

describe("the live check", () => {
  it("accepts a translation with the English placeholders", () => {
    const check = checkTranslation(CHANNEL_KEY, "Entra in {channel} sull'altro hub?", "it");
    expect(check).toEqual({ parses: true, missing: [], unknown: [], valid: true });
  });

  it("names a missing placeholder", () => {
    const check = checkTranslation(CHANNEL_KEY, "Entra nell'altro hub?", "it");
    expect(check.valid).toBe(false);
    expect(check.missing).toEqual(["channel"]);
  });

  it("names an unknown placeholder and suggests the missing one it was meant to be", () => {
    const check = checkTranslation(CHANNEL_KEY, "Bessire dae {canale}?", "sc");
    expect(check).toMatchObject({ parses: true, missing: ["channel"], unknown: ["canale"], valid: false });
    const fixes = suggestFixes(check);
    expect(fixes).toEqual([{ from: "canale", to: "channel" }]);
    expect(applyFix("Bessire dae {canale}? {canale}", fixes[0])).toBe("Bessire dae {channel}? {channel}");
  });

  it("reports text that does not parse as ICU", () => {
    expect(checkTranslation(CHANNEL_KEY, "Entra in {channel", "it")).toMatchObject({ parses: false, valid: false });
  });

  it("reads a plural by its parsed message, not by the words in its branches", () => {
    const ok = checkTranslation(PLURAL_KEY, "{count, plural, one {# messaggio nuovo} other {# messaggi nuovi}}", "it");
    expect(ok.valid).toBe(true);
    const bad = checkTranslation(PLURAL_KEY, "{n, plural, one {# messaggio} other {# messaggi}}", "it");
    expect(bad).toMatchObject({ missing: ["count"], unknown: ["n"], valid: false });
  });

  it("is exactly the loader's rule: valid in the editor means kept by sanitizePackStrings", () => {
    const cases: [string, string][] = [
      [CHANNEL_KEY, "Entra in {channel}?"],
      [CHANNEL_KEY, "Entra in {canale}?"],
      [CHANNEL_KEY, "Entra in {channel"],
      [PLURAL_KEY, "{count, plural, one {# nuovo} other {# nuovi}}"],
      [PLURAL_KEY, "{count, plural, one {# nuovo"],
      ["modal.cancel", "Annulla"],
    ];
    for (const [key, value] of cases) {
      expect(checkTranslation(key, value, "it").valid).toBe(key in sanitizePackStrings({ [key]: value }, "it"));
      expect(checkTranslation(key, value, "it").valid).toBe(
        argNames(value, "it") !== null && argNames(value, "it") === argNames(ENGLISH[key], "en"),
      );
    }
  });

  it("renders a sample with test values and leaves a wrong placeholder literal", () => {
    expect(sampleRender(CHANNEL_KEY, "Bessire dae {canale}?", "sc")).toEqual({
      values: [{ name: "channel", value: "Hangar" }],
      text: "Bessire dae {canale}?",
    });
    expect(sampleRender(PLURAL_KEY, "{count, plural, one {# nuovo} other {# nuovi}}", "it")?.text).toBe("3 nuovi");
    expect(sampleRender(CHANNEL_KEY, "Entra in {channel", "it")).toBeNull();
  });

  it("treats locked keys as locked, and keeps them out of what a pack may translate", () => {
    expect(isLockedKey(LOCKED_KEY)).toBe(true);
    expect(TRANSLATABLE_KEYS).not.toContain(LOCKED_KEY);
    expect(areaOf(LOCKED_KEY)).toBe("security");
    expect(keysOfArea("security")).toContain(LOCKED_KEY);
    expect(sanitizePackStrings({ [LOCKED_KEY]: "x" }, "it")).toEqual({});
  });
});

describe("areas, filters and coverage", () => {
  it("puts every translatable key in exactly one open area", () => {
    const total = (["chat", "voice", "settings", "hub", "welcome", "forum"] as const).reduce((n, id) => n + keysOfArea(id).length, 0);
    expect(total).toBe(TRANSLATABLE_KEYS.length);
  });

  it("counts coverage per area from the keys the loader keeps", () => {
    const voice = keysOfArea("voice");
    const strings: Record<string, string> = {};
    for (const k of voice.slice(0, 10)) strings[k] = ENGLISH[k];
    const analysis = analyze(strings, "it");
    const stats = areaStats(analysis);
    expect(stats.find((s) => s.id === "voice")!.percent).toBe(Math.round((10 / voice.length) * 100));
    expect(stats.find((s) => s.id === "chat")!.percent).toBe(0);
    expect(stats.find((s) => s.id === "security")).toMatchObject({ locked: true });
  });

  it("an invalid value is not counted as translated and lands in Non valide", () => {
    const strings = { [CHANNEL_KEY]: "Bessire dae {canale}?", "modal.cancel": "Annulla" };
    const analysis = analyze(strings, "sc");
    expect(analysis.invalid.has(CHANNEL_KEY)).toBe(true);
    expect(analysis.valid.has("modal.cancel")).toBe(true);
    const counts = filterCounts(strings, analysis, null);
    expect(counts.invalid).toBe(1);
    expect(counts.todo).toBe(TRANSLATABLE_KEYS.length - 2);
    const ctx = { strings, analysis, added: null, query: "" };
    expect(keysInView({ kind: "filter", id: "invalid" }, ctx)).toEqual([CHANNEL_KEY]);
    expect(keysInView({ kind: "filter", id: "todo" }, ctx)).not.toContain("modal.cancel");
  });

  it("searches keys, English and translations, locked keys included", () => {
    const strings = { "modal.cancel": "Annulla" };
    const ctx = { strings, analysis: analyze(strings, "it"), added: null };
    expect(keysInView({ kind: "area", id: "chat" }, { ...ctx, query: "annulla" })).toContain("modal.cancel");
    expect(keysInView({ kind: "area", id: "chat" }, { ...ctx, query: LOCKED_KEY })).toContain(LOCKED_KEY);
  });

  it("inserts a placeholder at the caret", () => {
    expect(insertAt("Entra in ?", 9, 9, "{channel}")).toEqual({ text: "Entra in {channel}?", caret: 18 });
  });

  it("cuts text at its placeholders", () => {
    expect(segments("Leave {channel}?")).toEqual([
      { text: "Leave ", mark: false },
      { text: "{channel}", mark: true },
      { text: "?", mark: false },
    ]);
    expect(segments("A {x} {channel}", new Set(["x"])).filter((s) => s.mark).map((s) => s.text)).toEqual(["{x}"]);
  });
});

describe("keys added since a release", () => {
  const history: KeyHistory = {
    versions: ["0.9.0", "0.10.0"],
    added: { "0.9.0": TRANSLATABLE_KEYS.slice(0, 100), "0.10.0": TRANSLATABLE_KEYS.slice(100, 150) },
  };

  it("is every key no release up to that version carried", () => {
    expect(keysAddedSince(history, "0.9.0")!.has(TRANSLATABLE_KEYS[120])).toBe(true);
    expect(keysAddedSince(history, "0.9.0")!.has(TRANSLATABLE_KEYS[10])).toBe(false);
    const sinceTen = keysAddedSince(history, "0.10.0")!;
    expect(sinceTen.has(TRANSLATABLE_KEYS[120])).toBe(false);
    expect(sinceTen.has(TRANSLATABLE_KEYS[200])).toBe(true);
    expect(sinceTen.size).toBe(TRANSLATABLE_KEYS.length - 150);
  });

  it("is null for a version it cannot read", () => {
    expect(keysAddedSince(history, "soon")).toBeNull();
  });
});
