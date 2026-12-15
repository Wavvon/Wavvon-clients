export const WIDGET_MODES = ["counts", "names", "voice"] as const;
export type WidgetMode = (typeof WIDGET_MODES)[number];
export const WIDGET_THEMES = ["light", "dark", "auto"] as const;
export type WidgetTheme = (typeof WIDGET_THEMES)[number];
export const WIDGET_PARTS = ["header", "who", "button"] as const;
export type PartId = (typeof WIDGET_PARTS)[number];
export const WIDGET_ALIGNS = ["left", "center"] as const;
export type WidgetAlign = (typeof WIDGET_ALIGNS)[number];
export const WIDGET_BUTTON_PLACES = ["below_full", "below_compact", "header"] as const;
export type WidgetButtonPlace = (typeof WIDGET_BUTTON_PLACES)[number];
export const WIDGET_DENSITIES = ["compact", "normal", "roomy"] as const;
export type WidgetDensity = (typeof WIDGET_DENSITIES)[number];

/** What the hub's page says when a label is left empty. The page is English
 *  whatever the admin's language, so these are shown as the placeholders. */
export const WIDGET_DEFAULT_WORDS = { online: "online", more: "more", join: "Join" } as const;

export const WIDGET_NAME_MAX = 64;
export const LABEL_MAX = 32;
export const NOTE_MAX = 200;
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
  /** The word after the online count; null is "online". */
  online_label: string | null;
  /** The word after "+N"; null is "more". */
  more_label: string | null;
  /** `#rrggbb`; null is the default amber. */
  accent: string | null;
  theme: WidgetTheme;
  /** The three parts top to bottom. */
  order: PartId[];
  align: WidgetAlign;
  button_place: WidgetButtonPlace;
  density: WidgetDensity;
  /** The admin's own note; never part of the widget. */
  note: string | null;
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
  /** Whether the hub takes the labels, layout and note (`hub.widgets.layout`).
   *  An older hub refuses those fields, so they are left out of what is sent. */
  layout: boolean;
}

/** Fields only a hub with `hub.widgets.layout` knows. */
const LAYOUT_KEYS: (keyof WidgetInput)[] = [
  "online_label", "more_label", "order", "align", "button_place", "density", "note",
];

const INPUT_KEYS: (keyof WidgetInput)[] = [
  "name", "mode", "show_banner", "avatars", "max_names", "voice_rooms", "invite_code",
  "button_label", "accent", "theme", "width", "height", ...LAYOUT_KEYS,
];

const LAYOUT_DEFAULTS: Pick<WidgetInput, "online_label" | "more_label" | "order" | "align" | "button_place" | "density" | "note"> = {
  online_label: null, more_label: null, order: [...WIDGET_PARTS], align: "left",
  button_place: "below_compact", density: "normal", note: null,
};

/** The editable fields of a widget. One an older hub never sent takes its default. */
export function toInput(w: WidgetInput): WidgetInput {
  const input = { ...LAYOUT_DEFAULTS } as Record<string, unknown>;
  for (const k of INPUT_KEYS) if (w[k] !== undefined) input[k] = w[k];
  return input as unknown as WidgetInput;
}

/** What goes to the hub: without the fields an older hub would refuse. */
export function forHub(input: WidgetInput, layout: boolean): WidgetInput {
  if (layout) return input;
  const out = { ...input } as Record<string, unknown>;
  for (const k of LAYOUT_KEYS) delete out[k];
  return out as unknown as WidgetInput;
}

export function newWidgetInput(name: string): WidgetInput {
  return {
    name, mode: "counts", show_banner: false, avatars: false, max_names: 10, voice_rooms: null,
    invite_code: null, button_label: null, accent: null, theme: "light", width: 320, height: 240,
    ...LAYOUT_DEFAULTS, order: [...WIDGET_PARTS],
  };
}

/** The order with one part moved one place up (-1) or down (+1). */
export function movePart(order: PartId[], part: PartId, by: -1 | 1): PartId[] {
  const i = order.indexOf(part);
  const j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** The order with one part put where another is. */
export function dropPart(order: PartId[], part: PartId, onto: PartId): PartId[] {
  if (part === onto) return order;
  const rest = order.filter((p) => p !== part);
  const at = order.indexOf(onto);
  rest.splice(at, 0, part);
  return rest;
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

export function matchesQuery(w: Pick<WidgetInput, "name" | "note">, query: string): boolean {
  const q = query.trim().toLocaleLowerCase();
  return !q || w.name.toLocaleLowerCase().includes(q) || (w.note ?? "").toLocaleLowerCase().includes(q);
}

export function clampInt(value: string, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || value.trim() === "") return fallback;
  return Math.min(max, Math.max(min, n));
}

