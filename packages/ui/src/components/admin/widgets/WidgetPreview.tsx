import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PartId } from "./widgetModel";
import { FALLBACK_STRIPS, measureParts } from "./measureParts";
import type { PartStrips } from "./measureParts";
import { WIDGET_PARTS, splitStyles } from "./widgetModel";

interface Props {
  /** The page the hub rendered for the draft; null until the first answer. */
  doc: string | null;
  width: number;
  height: number;
  /** Drawn at this fraction of the real size (1 = real size). */
  scale: number;
  order: PartId[];
  open: PartId | null;
  onToggle: (part: PartId | null) => void;
  editor: (part: PartId) => ReactNode;
  /** Absent where the hub cannot reorder the parts. */
  onDrop?: (part: PartId, onto: PartId) => void;
}

export const PEN_LABEL = {
  header: "hub.admin.widgets.edit_header",
  who: "hub.admin.widgets.edit_who",
  button: "hub.admin.widgets.edit_button",
} as const;
const POPOVER_WIDTH = 280;
/** A pen's height plus a gap: pens in the same corner never overlap, however
 *  small the scaled parts are. */
const PEN_STEP = 26;
const PEN_INSET = 4;

/** Each part's pen offset from the top of its strip, pushed down where the
 *  pen above would cover it. A part beside another (a button on the header
 *  row) has its own corner and is left alone. */
function penOffsets(strips: PartStrips, scale: number): Record<PartId, number> {
  const out = { header: PEN_INSET, who: PEN_INSET, button: PEN_INSET } as Record<PartId, number>;
  const column = WIDGET_PARTS.filter((p) => strips[p].left === undefined)
    .sort((a, b) => strips[a].top - strips[b].top);
  let next = -Infinity;
  for (const part of column) {
    const top = Math.max(strips[part].top * scale + PEN_INSET, next);
    out[part] = top - strips[part].top * scale;
    next = top + PEN_STEP;
  }
  return out;
}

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

export function WidgetPreview({ doc, width, height, scale, order, open, onToggle, editor, onDrop }: Props) {
  const { t } = useTranslation();
  const frame = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [strips, setStrips] = useState<PartStrips>(FALLBACK_STRIPS);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [dragging, setDragging] = useState<PartId | null>(null);
  const [over, setOver] = useState<PartId | null>(null);
  const page = useMemo(() => splitStyles(doc ?? ""), [doc]);
  const orderRef = useRef(order);
  orderRef.current = order;

  const measure = useCallback(() => {
    const d = frame.current?.contentDocument;
    if (d?.body) setStrips(measureParts(d, orderRef.current));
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
    const top = Math.min(r.bottom + 8, Math.max(8, window.innerHeight - (popover.current?.offsetHeight ?? 0) - 8));
    setSpot({ top, left });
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
  }, [open, place, strips, scale]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!stage.current?.contains(target) && !popover.current?.contains(target)) onToggle(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The popover closes first; the dialog around it stays.
      e.stopPropagation();
      onToggle(null);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open, onToggle]);

  const buttonBeside = strips.button.left !== undefined;
  const pens = penOffsets(strips, scale);

  return (
    <div className="wg-stage" ref={stage} style={{ width: width * scale, height: height * scale }}>
      <div className="wg-scaled" style={{ width, height, transform: scale === 1 ? undefined : `scale(${scale})` }}>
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
      </div>
      <div className="wg-overlay">
        {WIDGET_PARTS.map((part) => {
          const s = strips[part];
          const edge = part === "header" ? 0 : 6;
          const box = s.left !== undefined && s.width !== undefined
            ? { top: s.top * scale, height: s.height * scale, left: s.left * scale, width: s.width * scale }
            : { top: s.top * scale, height: s.height * scale, left: edge, right: edge };
          const cls = [
            "wg-part",
            open === part ? "open" : "",
            part === "header" && buttonBeside ? "pen-left" : "",
            over === part && dragging && dragging !== part ? "drop" : "",
            dragging === part ? "dragging" : "",
          ].filter(Boolean).join(" ");
          return (
            <div
              key={part}
              className={cls}
              style={box}
              draggable={!!onDrop && !(part === "button" && buttonBeside)}
              onDragStart={(e) => { setDragging(part); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", part); }}
              onDragEnd={() => { setDragging(null); setOver(null); }}
              onDragOver={(e) => { if (dragging && onDrop) { e.preventDefault(); setOver(part); } }}
              onDragLeave={() => setOver((o) => (o === part ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragging && onDrop) onDrop(dragging, part);
                setDragging(null);
                setOver(null);
              }}
            >
              <button
                type="button"
                className="wg-pen"
                style={{ top: pens[part] }}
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
