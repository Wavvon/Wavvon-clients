import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PartId } from "./widgetModel";
import { FALLBACK_STRIPS, measureParts } from "./measureParts";
import type { PartStrips } from "./measureParts";
import { splitStyles } from "./widgetModel";

interface Props {
  /** The page the hub rendered for the draft; null until the first answer. */
  doc: string | null;
  width: number;
  height: number;
  open: PartId | null;
  onToggle: (part: PartId | null) => void;
  editor: (part: PartId) => ReactNode;
}

const PARTS: PartId[] = ["header", "who", "button"];
const PEN_LABEL = {
  header: "hub.admin.widgets.edit_header",
  who: "hub.admin.widgets.edit_who",
  button: "hub.admin.widgets.edit_button",
} as const;
const POPOVER_WIDTH = 260;

function PencilIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

interface Spot {
  top: number;
  left: number;
}

export function WidgetPreview({ doc, width, height, open, onToggle, editor }: Props) {
  const { t } = useTranslation();
  const frame = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [strips, setStrips] = useState<PartStrips>(FALLBACK_STRIPS);
  const [spot, setSpot] = useState<Spot | null>(null);
  const page = useMemo(() => splitStyles(doc ?? ""), [doc]);

  const measure = useCallback(() => {
    const d = frame.current?.contentDocument;
    if (d?.body) setStrips(measureParts(d));
  }, []);

  const sheet = useRef<CSSStyleSheet | null>(null);
  // A change to the colours alone leaves the HTML, and so srcDoc, identical: the
  // frame does not reload and onLoad does not run again. The stylesheet the
  // loaded document adopted is replaced in place instead.
  const applyCss = useCallback(() => {
    const d = frame.current?.contentDocument;
    const w = frame.current?.contentWindow;
    if (!d?.body || !w) return;
    let s = sheet.current;
    if (!s || !d.adoptedStyleSheets.includes(s)) {
      s = new (w as unknown as typeof globalThis).CSSStyleSheet();
      sheet.current = s;
      d.adoptedStyleSheets = [s];
    }
    s.replaceSync(page.css ?? "");
    measure();
  }, [measure, page.css]);

  useEffect(applyCss, [applyCss]);

  const onLoad = useCallback(() => {
    const d = frame.current?.contentDocument;
    const w = frame.current?.contentWindow;
    if (!d?.body || !w) return;
    applyCss();
    d.addEventListener("load", measure, true);
    w.addEventListener("scroll", measure);
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(measure).observe(d.body);
  }, [measure, applyCss]);

  const place = useCallback(() => {
    const pen = stage.current?.querySelector(".wg-part.open .wg-pen");
    if (!pen) return;
    const r = pen.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.right - POPOVER_WIDTH), window.innerWidth - POPOVER_WIDTH - 8);
    setSpot({ top: r.bottom + 8, left });
  }, []);

  useEffect(() => {
    if (!open) { setSpot(null); return; }
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place, strips]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!stage.current?.contains(target) && !popover.current?.contains(target)) onToggle(null);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onToggle(null); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open, onToggle]);

  return (
    <div className="wg-stage" ref={stage} style={{ width, height }}>
      <iframe
        ref={frame}
        className="wg-frame"
        title={t("hub.admin.widgets.preview_frame")}
        sandbox="allow-same-origin"
        srcDoc={page.html}
        width={width}
        height={height}
        onLoad={onLoad}
      />
      <div className="wg-overlay">
        {PARTS.map((part) => {
          const s = strips[part];
          const edge = part === "header" ? 0 : 6;
          return (
            <div
              key={part}
              className={`wg-part${open === part ? " open" : ""}`}
              style={{ top: s.top, height: s.height, left: edge, right: edge }}
            >
              <button
                type="button"
                className="wg-pen"
                aria-label={t(PEN_LABEL[part])}
                aria-expanded={open === part}
                onClick={() => onToggle(open === part ? null : part)}
              >
                <PencilIcon />
              </button>
            </div>
          );
        })}
      </div>
      {open && (
        <div
          ref={popover}
          className="wg-popover"
          role="dialog"
          aria-label={t(PEN_LABEL[open])}
          style={spot ? { top: spot.top, left: spot.left } : { visibility: "hidden" }}
        >
          {editor(open)}
        </div>
      )}
    </div>
  );
}
