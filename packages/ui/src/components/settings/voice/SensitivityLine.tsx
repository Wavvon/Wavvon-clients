import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";

export const SENSITIVITY_MAX = 0.2;
const MIN = 0.001;

interface Props {
  level: number;
  threshold: number;
  onChange: (v: number) => void;
}

/** The mic level bar with the yellow line you drag to set how loud you have to be. */
export function SensitivityLine({ level, threshold, onChange }: Props) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const latest = useRef(onChange);
  latest.current = onChange;

  function valueAt(clientX: number): number {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return threshold;
    return Math.max(MIN, Math.min(SENSITIVITY_MAX, ((clientX - rect.left) / rect.width) * SENSITIVITY_MAX));
  }

  function onKeyDown(e: KeyboardEvent) {
    const step = SENSITIVITY_MAX / 100;
    const delta = e.key === "ArrowRight" || e.key === "ArrowUp" ? step : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -step : 0;
    if (!delta) return;
    e.preventDefault();
    onChange(Math.max(MIN, Math.min(SENSITIVITY_MAX, threshold + delta)));
  }

  useEffect(() => {
    const up = () => { dragging.current = false; };
    const move = (e: globalThis.MouseEvent) => {
      if (dragging.current) latest.current(valueAt(e.clientX));
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
  }, []);

  const fillPct = Math.min(100, (level / SENSITIVITY_MAX) * 100);
  const markerPct = Math.min(100, (threshold / SENSITIVITY_MAX) * 100);

  return (
    <div
      className="mic-meter"
      ref={ref}
      onMouseDown={(e: MouseEvent) => {
        dragging.current = true;
        onChange(valueAt(e.clientX));
      }}
      onKeyDown={onKeyDown}
      role="slider"
      tabIndex={0}
      aria-label={t("settings.voice.vad.sensitivity")}
      aria-valuemin={0}
      aria-valuemax={SENSITIVITY_MAX}
      aria-valuenow={threshold}
    >
      <div className={`mic-meter-fill${level >= threshold ? " triggered" : ""}`} style={{ width: `${fillPct}%` }} />
      <div className="mic-meter-marker" style={{ left: `${markerPct}%` }} />
    </div>
  );
}
