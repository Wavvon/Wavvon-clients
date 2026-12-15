import { checkTranslation, ENGLISH, isLockedKey, TRANSLATABLE_KEYS, type TranslationCheck } from "@wavvon/i18n";

export type AreaId = "chat" | "voice" | "settings" | "hub" | "welcome" | "forum" | "security";

/** Display order. `security` is the locked area: every locked key, whatever its prefix. */
export const AREA_IDS: AreaId[] = ["chat", "voice", "settings", "hub", "welcome", "forum", "security"];

type OpenArea = Exclude<AreaId, "security">;

// The first segment of a key decides its area; a key no list names is chat.
const AREA_PREFIXES: Record<Exclude<OpenArea, "chat">, string[]> = {
  voice: ["voice", "voice_message", "connection"],
  settings: ["settings", "shortcuts", "notify", "push", "update"],
  hub: ["hub", "hub_setup", "hub_card", "crest", "alliance", "alliances", "webhooks", "admin", "issuer_picker", "discover", "directory", "findable"],
  welcome: ["welcome", "onboarding", "identity_setup", "join_form", "survey", "challenge", "application", "lobby"],
  forum: ["forum", "events"],
};

const PREFIX_AREA = new Map<string, OpenArea>(
  (Object.entries(AREA_PREFIXES) as [OpenArea, string[]][]).flatMap(([area, prefixes]) => prefixes.map((p) => [p, area] as const)),
);

export function areaOf(key: string): AreaId {
  if (isLockedKey(key)) return "security";
  return PREFIX_AREA.get(key.split(".")[0]) ?? "chat";
}

const LOCKED_KEYS = Object.keys(ENGLISH).filter((k) => !k.startsWith("_") && isLockedKey(k));

const BY_AREA = new Map<AreaId, string[]>(AREA_IDS.map((id) => [id, []]));
for (const key of TRANSLATABLE_KEYS) BY_AREA.get(areaOf(key))!.push(key);
BY_AREA.set("security", LOCKED_KEYS);

export function keysOfArea(id: AreaId): string[] {
  return BY_AREA.get(id)!;
}

export const AREA_LABEL: Record<AreaId, string> = {
  chat: "translations.area.chat",
  voice: "translations.area.voice",
  settings: "translations.area.settings",
  hub: "translations.area.hub",
  welcome: "translations.area.welcome",
  forum: "translations.area.forum",
  security: "translations.area.security",
};

export type FilterId = "todo" | "invalid" | "new";

export const FILTER_LABEL: Record<FilterId, string> = {
  todo: "translations.filter.todo",
  invalid: "translations.filter.invalid",
  new: "translations.filter.new",
};

/** The strings with `text` as the value of `key`; an empty text takes the key out. */
export function withText(strings: Record<string, string>, key: string | null, text: string): Record<string, string> {
  if (!key || (strings[key] ?? "") === text) return strings;
  const next = { ...strings };
  if (text === "") delete next[key];
  else next[key] = text;
  return next;
}

/** How many keys differ between two sets of strings. */
export function changedKeys(a: Record<string, string>, b: Record<string, string>): number {
  let n = 0;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if ((a[k] ?? "") !== (b[k] ?? "")) n++;
  return n;
}
export type View = { kind: "area"; id: AreaId } | { kind: "filter"; id: FilterId };

export interface Analysis {
  /** Translatable keys whose text the loader keeps. */
  valid: Set<string>;
  /** Translatable keys with text the loader would drop. */
  invalid: Set<string>;
}

const verdicts = new Map<string, boolean>();

function isValid(key: string, value: string, locale: string): boolean {
  const id = `${locale}\u0000${key}\u0000${value}`;
  let v = verdicts.get(id);
  if (v === undefined) {
    v = checkTranslation(key, value, locale).valid;
    if (verdicts.size > 20000) verdicts.clear();
    verdicts.set(id, v);
  }
  return v;
}

export function analyze(strings: Record<string, string>, locale: string): Analysis {
  const valid = new Set<string>();
  const invalid = new Set<string>();
  for (const key of TRANSLATABLE_KEYS) {
    const value = strings[key];
    if (typeof value !== "string" || value === "") continue;
    (isValid(key, value, locale) ? valid : invalid).add(key);
  }
  return { valid, invalid };
}

export interface AreaStat {
  id: AreaId;
  locked: boolean;
  total: number;
  /** 0 to 100. */
  percent: number;
}

export function areaStats(analysis: Analysis): AreaStat[] {
  return AREA_IDS.map((id) => {
    const keys = keysOfArea(id);
    if (id === "security") return { id, locked: true, total: keys.length, percent: 0 };
    const done = keys.filter((k) => analysis.valid.has(k)).length;
    return { id, locked: false, total: keys.length, percent: keys.length ? Math.round((done / keys.length) * 100) : 0 };
  });
}

export function coveragePercent(analysis: Analysis): number {
  return Math.round((analysis.valid.size / TRANSLATABLE_KEYS.length) * 100);
}

export interface FilterCounts {
  todo: number;
  invalid: number;
  /** Null when the pack records no source keys or names no version. */
  new: number | null;
}

export function filterCounts(strings: Record<string, string>, analysis: Analysis, added: Set<string> | null): FilterCounts {
  const translated = TRANSLATABLE_KEYS.filter((k) => typeof strings[k] === "string" && strings[k] !== "").length;
  return { todo: TRANSLATABLE_KEYS.length - translated, invalid: analysis.invalid.size, new: added ? added.size : null };
}

interface ListContext {
  strings: Record<string, string>;
  analysis: Analysis;
  added: Set<string> | null;
  query: string;
}

export function keysInView(view: View, ctx: ListContext): string[] {
  const query = ctx.query.trim().toLowerCase();
  if (query) {
    return [...TRANSLATABLE_KEYS, ...LOCKED_KEYS].filter(
      (k) => k.toLowerCase().includes(query) || ENGLISH[k].toLowerCase().includes(query) || (ctx.strings[k] ?? "").toLowerCase().includes(query),
    );
  }
  if (view.kind === "area") return keysOfArea(view.id);
  if (view.id === "invalid") return TRANSLATABLE_KEYS.filter((k) => ctx.analysis.invalid.has(k));
  if (view.id === "new") return TRANSLATABLE_KEYS.filter((k) => ctx.added?.has(k));
  return TRANSLATABLE_KEYS.filter((k) => !ctx.strings[k]);
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}

export interface Fix {
  from: string;
  to: string;
}

/** For each placeholder the English lacks, the missing one it was most likely meant to be. */
export function suggestFixes(check: TranslationCheck): Fix[] {
  const free = [...check.missing];
  const fixes: Fix[] = [];
  for (const from of check.unknown) {
    if (free.length === 0) break;
    let best = 0;
    free.forEach((candidate, i) => {
      if (distance(from, candidate) < distance(from, free[best])) best = i;
    });
    fixes.push({ from, to: free.splice(best, 1)[0] });
  }
  return fixes;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function applyFix(text: string, fix: Fix): string {
  return text.replace(new RegExp(`\\{(\\s*)${escapeRe(fix.from)}(\\s*[,}])`, "g"), `{$1${fix.to}$2`);
}

export function insertAt(text: string, start: number, end: number, token: string): { text: string; caret: number } {
  return { text: text.slice(0, start) + token + text.slice(end), caret: start + token.length };
}

export interface Segment {
  text: string;
  /** A placeholder, or (for a translation) one the English does not have. */
  mark: boolean;
}

const PLACEHOLDER = /\{\s*([A-Za-z_]\w*)\s*(?=[,}])|<\/?[A-Za-z]\w*>/g;

/** The text cut at its placeholders; `only` limits the marks to those names. */
export function segments(text: string, only?: Set<string>): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER)) {
    if (only && !(m[1] && only.has(m[1]))) continue;
    let end = m.index + m[0].length;
    if (m[1] && text[end] === "}") end += 1;
    if (m.index > last) out.push({ text: text.slice(last, m.index), mark: false });
    out.push({ text: text.slice(m.index, end), mark: true });
    last = end;
  }
  if (last < text.length) out.push({ text: text.slice(last), mark: false });
  return out;
}

const isTranslated = (strings: Record<string, string>, k: string) => typeof strings[k] === "string" && strings[k] !== "";

/** The keys a pack knew when it was opened: the untranslated ones it lists plus every one it translates. */
export function knownKeys(sourceKeys: readonly string[], strings: Record<string, string>): Set<string> {
  const known = new Set(sourceKeys);
  for (const k of TRANSLATABLE_KEYS) if (isTranslated(strings, k)) known.add(k);
  return known;
}

/** The translatable keys the pack did not know. */
export function keysAddedSince(known: ReadonlySet<string>): Set<string> {
  return new Set(TRANSLATABLE_KEYS.filter((k) => !known.has(k)));
}

/** What a save lists: the known keys still untranslated. A new key is never added. */
export function recordedSourceKeys(known: ReadonlySet<string>, strings: Record<string, string>): string[] {
  return TRANSLATABLE_KEYS.filter((k) => known.has(k) && !isTranslated(strings, k));
}

/** "0.10.0" as "0.10", the way the filter names it. */
export function releaseLabel(version: string): string {
  const m = /^(\d+)\.(\d+)/.exec(version.trim());
  return m ? `${m[1]}.${m[2]}` : version;
}
