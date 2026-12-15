import type { PartId } from "./widgetModel";

export interface Strip {
  top: number;
  height: number;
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

/**
 * Where the page puts its three parts, read off the page the hub rendered
 * (the iframe has no scripts but is same-origin, so its layout can be read).
 * A part the page left out, like the button of a widget with no invite, gets
 * a strip where it would be, so its pencil is still there.
 */
export function measureParts(doc: Document): PartStrips {
  const kids = Array.from(doc.body?.children ?? []);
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
