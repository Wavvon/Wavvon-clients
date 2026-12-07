import { describe, expect, it } from "vitest";
import { contextProblems } from "../../../../../i18n/contextProblems";
import context from "../../../../../i18n/context.json";
import en from "../../../../../i18n/en.json";
import { LOCKED_KEY_PREFIXES, sanitizePackStrings } from "@wavvon/i18n";

const english = { "a.title": "Join {channel}", "a.count": "{n, plural, one {# item} other {# items}}", "a.plain": "Join" };

describe("contextProblems", () => {
  it("accepts notes for existing keys and the placeholders they have", () => {
    expect(contextProblems({ "a.title": { note: "x", placeholders: { channel: "y" } }, "a.count": { placeholders: { n: "y" } }, "a.plain": { note: "z" } }, english)).toEqual([]);
  });

  it("names a note whose key left the catalogue", () => {
    expect(contextProblems({ "a.gone": { note: "x" } }, english)).toEqual(['"a.gone" is not a key of en.json any more']);
  });

  it("names a placeholder note for a placeholder the English does not have", () => {
    const [problem] = contextProblems({ "a.title": { placeholders: { hub: "y" } }, "a.plain": { placeholders: { name: "y" } } }, english);
    expect(problem).toContain('"a.title" describes {hub}');
  });

  it("names an entry with nothing in it", () => {
    expect(contextProblems({ "a.plain": {} }, english)).toEqual(['"a.plain" has neither a note nor placeholder notes']);
  });
});

describe("context.json", () => {
  it("matches the English catalogue", () => {
    expect(contextProblems(context as never, en as Record<string, string>)).toEqual([]);
  });

  it("is not taken from a language pack", () => {
    const sanitized = sanitizePackStrings({ "alliance.voice.confirm.title": "Unisciti a {channel}?", note: "x" }, "it");
    expect(Object.keys(sanitized)).toEqual(["alliance.voice.confirm.title"]);
    expect(LOCKED_KEY_PREFIXES.length).toBeGreaterThan(0);
  });
});
