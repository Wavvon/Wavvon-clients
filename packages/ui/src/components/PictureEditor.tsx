import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useTranslation } from "react-i18next";
import { FocusTrap } from "./FocusTrap";
import { useCloseOnEscape } from "../hooks/useCloseOnEscape";
import { MAX_COVER_URL, MAX_DATA_URL, drawPicture, loadPicture, pictureSize, pictureToDataUrl } from "../utils/imageFile";
import { AUTO_FIT, MAX_ZOOM, clampView, minZoom, type PictureView, type Size } from "../utils/pictureFit";

export type PictureShape = "hub" | "avatar" | "background" | "cover";

const SQUARES = [64, 40, 24].map((side) => ({ width: side, height: side }));
/** What each picture is saved at, and how it is shown in the app. */
const SHAPES: Record<PictureShape, { frame: Size; small: Size[] }> = {
  hub: { frame: { width: 128, height: 128 }, small: SQUARES },
  avatar: { frame: { width: 128, height: 128 }, small: SQUARES },
  // The hub card shows a strip of it.
  background: { frame: { width: 1280, height: 720 }, small: [{ width: 220, height: 48 }] },
  cover: { frame: { width: 960, height: 240 }, small: [{ width: 160, height: 40 }] },
};
const STAGE = 320;
const KEY_STEP = 0.02;
const ZOOM_STEP = 1.1;

/** Lets the person place a picture file in its frame. Null when they cancel;
 *  rejects with "not_image", "too_large" or "load_failed". */
export async function askPicture(file: File, shape: PictureShape): Promise<string | null> {
  const img = await loadPicture(file);
  const host = document.body.appendChild(document.createElement("div"));
  // Above the settings it is opened from, as `askConfirm`.
  host.style.cssText = "position: relative; z-index: 9500;";
  const root = createRoot(host);
  return new Promise((resolve) => {
    const settle = (url: string | null) => {
      root.unmount();
      host.remove();
      resolve(url);
    };
    root.render(<PictureEditor img={img} shape={shape} onSettle={settle} />);
  });
}

/** The words for what `askPicture` rejects with. */
export const PICTURE_ERROR_KEY = {
  not_image: "settings.profile.cover.error_not_image",
  too_large: "settings.profile.cover.error_too_large",
  load_failed: "settings.profile.cover.error_load_failed",
} as const;

export function pictureErrorKey(e: unknown) {
  const code = e instanceof Error ? e.message : "";
  return PICTURE_ERROR_KEY[code as keyof typeof PICTURE_ERROR_KEY] ?? PICTURE_ERROR_KEY.load_failed;
}

function Preview({ img, view, frame, width, height, className }: { img: HTMLImageElement; view: PictureView; frame: Size; width: number; height: number; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dpr = window.devicePixelRatio || 1;
  useEffect(() => {
    if (ref.current) drawPicture(ref.current, img, view, frame);
  }, [img, view, frame, dpr]);
  return <canvas ref={ref} className={className} width={Math.round(width * dpr)} height={Math.round(height * dpr)} style={{ width, height }} aria-hidden="true" />;
}

function PictureEditor({ img, shape, onSettle }: { img: HTMLImageElement; shape: PictureShape; onSettle: (url: string | null) => void }) {
  const { t } = useTranslation();
  const { frame, small } = SHAPES[shape];
  const picture = pictureSize(img);
  const least = minZoom(picture, frame);
  const [view, setView] = useState<PictureView>(AUTO_FIT);
  const stage = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const stageHeight = (STAGE * frame.height) / frame.width;
  useCloseOnEscape(() => onSettle(null));

  const change = (next: (v: PictureView) => PictureView) => setView((v) => clampView(next(v), picture, frame));
  // Zoom keeps the centre of the frame where it is on the picture.
  const zoomBy = (factor: number) => change((v) => {
    const { zoom } = clampView({ ...v, zoom: v.zoom * factor }, picture, frame);
    return { zoom, x: (v.x * zoom) / v.zoom, y: (v.y * zoom) / v.zoom };
  });

  // React's own wheel listener is passive: it could not keep the page still.
  const latestZoom = useRef(zoomBy);
  latestZoom.current = zoomBy;
  useEffect(() => {
    const el = stage.current;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      latestZoom.current(Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) / 600));
    };
    el?.addEventListener("wheel", onWheel, { passive: false });
    return () => el?.removeEventListener("wheel", onWheel);
  }, []);

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const held = pointers.current;
    const from = held.get(e.pointerId);
    if (!from) return;
    const to = { x: e.clientX, y: e.clientY };
    const other = [...held].find(([id]) => id !== e.pointerId)?.[1];
    held.set(e.pointerId, to);
    const box = e.currentTarget.getBoundingClientRect();
    if (other) {
      const before = Math.hypot(from.x - other.x, from.y - other.y);
      const after = Math.hypot(to.x - other.x, to.y - other.y);
      if (before > 0) zoomBy(after / before);
    }
    // Two fingers move the picture by half of what each one does.
    const share = other ? 0.5 : 1;
    change((v) => ({ ...v, x: v.x + ((to.x - from.x) * share) / box.width, y: v.y + ((to.y - from.y) * share) / box.height }));
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const move: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const by = move[e.key];
    if (by) change((v) => ({ ...v, x: v.x + by[0] * KEY_STEP, y: v.y + by[1] * KEY_STEP }));
    else if (e.key === "+" || e.key === "=") zoomBy(ZOOM_STEP);
    else if (e.key === "-") zoomBy(1 / ZOOM_STEP);
    else return;
    e.preventDefault();
  }

  const release = (e: React.PointerEvent) => { pointers.current.delete(e.pointerId); };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={t("picture_editor.title")}>
      <FocusTrap>
        <div className="modal confirm-modal picture-editor">
          <h3>{t("picture_editor.title")}</h3>
          <div
            ref={stage}
            className={`picture-editor-stage picture-editor-${shape}`}
            role="group"
            tabIndex={0}
            aria-label={t("picture_editor.stage")}
            style={{ aspectRatio: `${frame.width} / ${frame.height}` }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            }}
            onPointerMove={onPointerMove}
            onPointerUp={release}
            onPointerCancel={release}
            onKeyDown={onKeyDown}
          >
            <Preview img={img} view={view} frame={frame} width={STAGE} height={stageHeight} className="picture-editor-canvas" />
          </div>
          <p className="muted">{t("picture_editor.hint")}</p>
          <div className="picture-editor-zoom">
            <input
              type="range"
              min={Math.log(least)}
              max={Math.log(MAX_ZOOM)}
              step={0.01}
              value={Math.log(view.zoom)}
              aria-label={t("picture_editor.zoom")}
              aria-valuetext={`${Math.round(view.zoom * 100)}%`}
              onChange={(e) => zoomBy(Math.exp(Number(e.target.value)) / view.zoom)}
            />
            <button type="button" className="btn-small" disabled={view.zoom === 1 && !view.x && !view.y} onClick={() => setView(AUTO_FIT)}>
              {t("picture_editor.auto")}
            </button>
          </div>
          <div className="picture-editor-small">
            <span className="muted">{t("picture_editor.preview")}</span>
            {small.map((s) => (
              <Preview key={s.width} img={img} view={view} frame={frame} width={s.width} height={s.height} className={`picture-editor-${shape}`} />
            ))}
          </div>
          <div className="confirm-modal-actions">
            <button type="button" className="btn-secondary" onClick={() => onSettle(null)}>{t("modal.cancel")}</button>
            <button type="button" className="btn-primary" autoFocus onClick={() => onSettle(pictureToDataUrl(img, view, frame, shape === "cover" ? MAX_COVER_URL : MAX_DATA_URL))}>
              {t("picture_editor.use")}
            </button>
          </div>
        </div>
      </FocusTrap>
    </div>
  );
}
