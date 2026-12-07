import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { hsvToRgb, normalizeHex, rgbToHex, rgbToHsv, type Hsv } from "../../themes/colorMath";
import { parseColor } from "../../themes/contrast";

interface Props {
  value: string;
  onChange: (hex: string) => void;
  /** Colours already in the theme, offered as swatches. */
  palette: string[];
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

function useDrag(onMove: (x: number, y: number) => void) {
  const ref = useRef<HTMLDivElement>(null);
  function at(e: ReactPointerEvent) {
    const r = ref.current!.getBoundingClientRect();
    onMove(clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height));
  }
  return {
    ref,
    onPointerDown: (e: ReactPointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); at(e); },
    onPointerMove: (e: ReactPointerEvent) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e); },
  };
}

/** Saturation and value square, hue bar, hex field and the theme's own colours. */
export function ColorPicker({ value, onChange, palette }: Props) {
  const { t } = useTranslation();
  const rgb = parseColor(value) ?? [0, 0, 0];
  const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(rgb));
  const [text, setText] = useState(rgbToHex(rgb));
  const last = useRef(rgbToHex(rgb));

  // An outside change (reset, a contrast fix) moves the handles; our own drags keep the hue even at grey.
  useEffect(() => {
    const hex = rgbToHex(parseColor(value) ?? [0, 0, 0]);
    if (hex !== last.current) {
      last.current = hex;
      setHsv(rgbToHsv(parseColor(hex)!));
      setText(hex);
    }
  }, [value]);

  function commit(next: Hsv) {
    const hex = rgbToHex(hsvToRgb(next));
    setHsv(next);
    setText(hex);
    last.current = hex;
    onChange(hex);
  }

  const square = useDrag((x, y) => commit({ ...hsv, s: x, v: 1 - y }));
  const hue = useDrag((x) => commit({ ...hsv, h: x * 360 }));

  return (
    <div className="te-picker">
      <div className="te-sv" {...square} style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h}, 100%, 50%))` }} role="presentation">
        <span className="te-knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
      </div>
      <div className="te-hue" {...hue} role="presentation">
        <span className="te-hue-knob" style={{ left: `${(hsv.h / 360) * 100}%` }} />
      </div>
      <div className="te-picker-row">
        <input
          className="te-hex-input"
          aria-label={t("themeeditor.picker.hex")}
          value={text}
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
            const hex = normalizeHex(e.target.value);
            if (hex) { setHsv(rgbToHsv(parseColor(hex)!)); last.current = hex; onChange(hex); }
          }}
          onBlur={() => setText(rgbToHex(parseColor(value) ?? [0, 0, 0]))}
        />
        {palette.length > 0 && <span className="te-hint">{t("themeeditor.picker.from_theme")}</span>}
        {palette.map((c) => (
          <button key={c} type="button" className="te-swatch-small" style={{ background: c }} aria-label={c} title={c} onClick={() => { const h = normalizeHex(c)!; last.current = h; setHsv(rgbToHsv(parseColor(h)!)); setText(h); onChange(h); }} />
        ))}
      </div>
    </div>
  );
}
