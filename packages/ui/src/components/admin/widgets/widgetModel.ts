export const WIDGET_MODES = ["counts", "names", "voice"] as const;
export type WidgetMode = (typeof WIDGET_MODES)[number];
export const WIDGET_THEMES = ["light", "dark", "auto"] as const;
export type WidgetTheme = (typeof WIDGET_THEMES)[number];
export const WIDGET_LANGS = ["en", "it", "es", "de"] as const;
export type WidgetLang = (typeof WIDGET_LANGS)[number];

export const WIDGET_NAME_MAX = 64;
export const BUTTON_LABEL_MAX = 32;
export const WIDGET_SIZE_MIN = 160;
export const WIDGET_SIZE_MAX = 1200;
export const DEFAULT_ACCENT = "#d99a2b";

/** A widget's configuration as the hub takes it (create, replace, preview). */
export interface WidgetInput {
  name: string;
  mode: WidgetMode;
  show_banner: boolean;
  avatars: boolean;
  max_names: number;
  /** Channel ids; null shows every voice room a plain member can see. */
  voice_rooms: string[] | null;
  invite_code: string | null;
  button_label: string | null;
  /** `#rrggbb`; null is the default amber. */
  accent: string | null;
  theme: WidgetTheme;
  lang: WidgetLang;
  width: number;
  height: number;
}

/** A widget the hub holds (`/admin/widgets`); times are unix seconds. */
export interface SavedWidget extends WidgetInput {
  id: string;
  created_at: number;
  updated_at: number;
}

export interface WidgetActions {
  /** Oldest first, at most 50. */
  list: () => Promise<SavedWidget[]>;
  /** Throws the hub's refusal, e.g. at the 50-widget cap. */
  create: (input: WidgetInput) => Promise<SavedWidget>;
  /** A total replace. */
  update: (id: string, input: WidgetInput) => Promise<SavedWidget>;
  remove: (id: string) => Promise<void>;
  /** The exact page the hub would serve for this configuration, unsaved. */
  preview: (input: WidgetInput) => Promise<string>;
}

const INPUT_KEYS: (keyof WidgetInput)[] = [
  "name", "mode", "show_banner", "avatars", "max_names", "voice_rooms", "invite_code",
  "button_label", "accent", "theme", "lang", "width", "height",
];

export function toInput(w: WidgetInput): WidgetInput {
  const input = {} as Record<string, unknown>;
  for (const k of INPUT_KEYS) input[k] = w[k];
  return input as unknown as WidgetInput;
}

export function newWidgetInput(name: string, lang: WidgetLang): WidgetInput {
  return {
    name, mode: "counts", show_banner: false, avatars: false, max_names: 10, voice_rooms: null,
    invite_code: null, button_label: null, accent: null, theme: "light", lang, width: 320, height: 240,
  };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => x === b[i]);
  return a === b;
}

/** How many fields of the draft differ from the saved widget. */
export function changeCount(draft: WidgetInput, saved: WidgetInput): number {
  return INPUT_KEYS.filter((k) => !sameValue(draft[k], saved[k])).length;
}

/** The snippet an admin pastes into a site: it frames the saved widget, never a draft. */
export function widgetEmbedCode(hubUrl: string, widget: Pick<SavedWidget, "id" | "width" | "height">): string {
  return `<iframe src="${hubUrl.replace(/\/+$/, "")}/widget/${widget.id}" width="${widget.width}" height="${widget.height}" style="border:0"></iframe>`;
}

/** The hub serves the banner from a root-relative path, which means nothing inside a srcdoc. */
export function previewDocument(html: string, hubUrl: string): string {
  return html.replace('src="/hub/landing-image"', `src="${hubUrl.replace(/\/+$/, "")}/hub/landing-image"`);
}

/**
 * The hub's page keeps its CSS in an inline <style>, and a srcdoc frame is held to the
 * client's own Content-Security-Policy, which forbids inline styles. The CSS is taken out
 * here and handed to the frame as a constructed stylesheet, which that policy does not govern.
 */
export function splitStyles(html: string): { html: string; css: string } {
  let css = "";
  const rest = html.replace(/<style>([\s\S]*?)<\/style>/g, (_, body: string) => { css += body; return ""; });
  return { html: rest, css };
}

/** The name a duplicate gets, within the hub's 64 characters. */
export function copyName(name: string, suffix: string): string {
  const room = WIDGET_NAME_MAX - suffix.length - 1;
  return `${name.slice(0, Math.max(1, room))} ${suffix}`;
}

export function matchesQuery(w: Pick<WidgetInput, "name">, query: string): boolean {
  const q = query.trim().toLocaleLowerCase();
  return !q || w.name.toLocaleLowerCase().includes(q);
}

export function clampInt(value: string, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || value.trim() === "") return fallback;
  return Math.min(max, Math.max(min, n));
}

export type PartId = "header" | "who" | "button";
