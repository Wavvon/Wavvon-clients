import { describe, expect, it } from "vitest";
import { argNames, checkTranslation, isLockedKey, sampleRender, sanitizePackStrings, TRANSLATABLE_KEYS, ENGLISH } from "@wavvon/i18n";
import {
  analyze, applyFix, areaOf, areaStats, filterCounts, insertAt, keysAddedSince, keysInView, keysOfArea, knownKeys, recordedSourceKeys, releaseLabel, segments, suggestFixes,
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

describe("keys added since the pack was made", () => {
  const first = TRANSLATABLE_KEYS[0];
  const second = TRANSLATABLE_KEYS[1];
  const last = TRANSLATABLE_KEYS[TRANSLATABLE_KEYS.length - 1];
  const older = TRANSLATABLE_KEYS.slice(0, -1);

  it("is every catalogue key the pack neither lists nor translates", () => {
    expect([...keysAddedSince(knownKeys(older, {}))]).toEqual([last]);
    expect([...keysAddedSince(knownKeys([], { [first]: "x" }))].includes(first)).toBe(false);
    expect(keysAddedSince(knownKeys(TRANSLATABLE_KEYS, {})).size).toBe(0);
  });

  it("lists only the known keys still untranslated, and a translated one leaves the list", () => {
    const known = knownKeys([first, second], { [first]: "x" });
    expect(recordedSourceKeys(known, { [first]: "x" })).toEqual([second]);
  });

  it("puts a known key back when its translation is cleared, and never adds an unknown one", () => {
    const known = knownKeys([], { [first]: "x" });
    expect(recordedSourceKeys(known, { [first]: "" })).toEqual([first]);
    expect(recordedSourceKeys(known, { [first]: "x", [last]: "y" })).toEqual([]);
    expect(recordedSourceKeys(known, {})).not.toContain(last);
  });

  it("is empty, not missing, for a fully translated pack", () => {
    const all = Object.fromEntries(TRANSLATABLE_KEYS.map((k) => [k, "x"]));
    expect(recordedSourceKeys(knownKeys([], all), all)).toEqual([]);
  });

  it("names a release by its major and minor", () => {
    expect(releaseLabel("0.10.2")).toBe("0.10");
    expect(releaseLabel("soon")).toBe("soon");
  });
});
