import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { formatClipTime, moveHandle, type ClipSelection } from "../../utils/soundClip";

interface Props {
  peaks: number[];
  duration: number;
  maxSecs: number;
  selection: ClipSelection;
  onChange: (sel: ClipSelection) => void;
}

const NUDGE = 0.1;

/** The file's waveform with the chosen piece lit and a handle at each end. */
export function SoundClipWaveform({ peaks, duration, maxSecs, selection, onChange }: Props) {
  const { t, i18n } = useTranslation();
  const trackRef = useRef<HTMLDivElement>(null);
  const pct = (secs: number) => `${duration > 0 ? (secs / duration) * 100 : 0}%`;

  function timeAt(clientX: number): number {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return ((clientX - rect.left) / rect.width) * duration;
  }

  function drag(which: "start" | "end") {
    return (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      let sel = selection;
      const move = (ev: PointerEvent) => {
        sel = moveHandle(sel, which, timeAt(ev.clientX), duration, maxSecs);
        onChange(sel);
      };
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    };
  }

  function keys(which: "start" | "end") {
    return (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -NUDGE : e.key === "ArrowRight" || e.key === "ArrowUp" ? NUDGE : 0;
      if (!step) return;
      e.preventDefault();
      onChange(moveHandle(selection, which, selection[which] + step * (e.shiftKey ? 10 : 1), duration, maxSecs));
    };
  }

  const handle = (which: "start" | "end") => (
    <div
      className={`sc-handle sc-handle-${which}`}
      style={{ left: pct(selection[which]) }}
      role="slider"
      tabIndex={0}
      aria-label={t(which === "start" ? "hub.admin.soundboard.new.start" : "hub.admin.soundboard.new.end")}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration * 10) / 10}
      aria-valuenow={Math.round(selection[which] * 10) / 10}
      aria-valuetext={formatClipTime(selection[which], i18n.language)}
      onPointerDown={drag(which)}
      onKeyDown={keys(which)}
    />
  );

  // Each time sits centred over its handle, unless that would run it off the
  // track or into the other one.
  const frac = (secs: number) => (duration > 0 ? secs / duration : 0);
  const close = frac(selection.end) - frac(selection.start) < 0.12;
  const shift = (f: number, side: "start" | "end") =>
    f < 0.05 ? "0" : f > 0.95 ? "-100%" : close ? (side === "start" ? "-100%" : "0") : "-50%";

  return (
    <div className="sc-wave">
      <div className="sc-wave-marks" aria-hidden="true">
        <span style={{ left: pct(selection.start), transform: `translateX(${shift(frac(selection.start), "start")})` }}>{formatClipTime(selection.start, i18n.language)}</span>
        <span style={{ left: pct(selection.end), transform: `translateX(${shift(frac(selection.end), "end")})` }}>{formatClipTime(selection.end, i18n.language)}</span>
      </div>
      <div className="sc-wave-track" ref={trackRef}>
        <div className="sc-bars" aria-hidden="true">
          {peaks.map((p, i) => {
            const at = ((i + 0.5) / peaks.length) * duration;
            const lit = at >= selection.start && at <= selection.end;
            return <span key={i} className={`sc-bar${lit ? " lit" : ""}`} style={{ height: `${Math.max(6, p * 100)}%` }} />;
          })}
        </div>
        <div className="sc-region" style={{ left: pct(selection.start), width: pct(selection.end - selection.start) }} />
        {handle("start")}
        {handle("end")}
      </div>
      <div className="sc-wave-axis" aria-hidden="true">
        <span>{formatClipTime(0, i18n.language, false)}</span>
        <span>{formatClipTime(duration, i18n.language, false)}</span>
      </div>
    </div>
  );
}
