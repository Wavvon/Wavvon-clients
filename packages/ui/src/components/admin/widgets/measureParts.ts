import type { PartId } from "./widgetModel";

export interface Strip {
  top: number;
  height: number;
  /** Set when the part sits beside another rather than across the page,
   *  like a button on the header row. */
  left?: number;
  width?: number;
}

export type PartStrips = Record<PartId, Strip>;

const PLACEHOLDER = 28;

/** Used until the page has loaded, and when it cannot be measured. */
export const FALLBACK_STRIPS: PartStrips = {
  header: { top: 0, height: 60 },
  who: { top: 64, height: PLACEHOLDER },
  button: { top: 98, height: 34 },
};

function span(els: Element[]): Strip | null {
  if (els.length === 0) return null;
  const rects = els.map((e) => e.getBoundingClientRect());
  const top = Math.min(...rects.map((r) => r.top));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  return { top, height: bottom - top };
}

/** A page from a hub before `hub.widgets.layout`: the parts are loose in the
 *  body, always header, who, button. */
function measureFlat(kids: Element[]): PartStrips {
  const online = kids.findIndex((k, i) => i > 0 && k.classList.contains("m"));
  const headerEls = kids.slice(0, online === -1 ? 1 : online + 1);
  const button = kids.find((k) => k.classList.contains("j"));
  const whoEls = kids.slice(headerEls.length).filter((k) => k !== button);

  const header = span(headerEls) ?? FALLBACK_STRIPS.header;
  const who = span(whoEls) ?? { top: header.top + header.height + 4, height: PLACEHOLDER };
  const below = who.top + who.height + 6;
  const buttonStrip = button
    ? span([button]) ?? FALLBACK_STRIPS.button
    : { top: below, height: PLACEHOLDER + 6 };
  return { header, who, button: buttonStrip };
}

/**
 * Where the page puts its three parts, read off the page the hub rendered
 * (the iframe has no scripts but is same-origin, so its layout can be read).
 * A part the page left out, like the button of a widget with no invite, gets
 * a strip where it would be in the widget's order, so its pencil is still
 * there.
 */
export function measureParts(doc: Document, order: readonly PartId[] = ["header", "who", "button"]): PartStrips {
  const main = doc.querySelector("body > main");
  if (!main) return measureFlat(Array.from(doc.body?.children ?? []));
  const kids = Array.from(main.children);
  const headerEl = kids.find((k) => k.classList.contains("h"));
  const whoEl = kids.find((k) => k.tagName === "SECTION" && !k.classList.contains("h"));
  const buttonEl = main.querySelector(".j");
  const found: Partial<PartStrips> = {};
  if (headerEl) found.header = span([headerEl]) ?? undefined;
  if (whoEl) found.who = span([whoEl]) ?? undefined;
  if (buttonEl) {
    const r = buttonEl.getBoundingClientRect();
    const inHeader = !!headerEl?.contains(buttonEl);
    found.button = inHeader
      ? { top: r.top - 4, height: r.height + 8, left: r.left - 4, width: r.width + 8 }
      : { top: r.top, height: r.height };
  }
  // A missing part goes after the one before it in the order (or at the top).
  const out = {} as PartStrips;
  let below = 0;
  for (const part of order) {
    const s = found[part] ?? { top: below + 4, height: part === "button" ? PLACEHOLDER + 6 : PLACEHOLDER };
    out[part] = s;
    if (s.left === undefined) below = Math.max(below, s.top + s.height);
  }
  return out;
}
