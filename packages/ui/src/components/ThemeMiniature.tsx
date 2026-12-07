import { useEffect, useMemo, useRef, useState } from "react";
import { previewVars } from "../themes/previewVars";
import type { Scheme, ThemePackage } from "../themes/theme";
import { ThemePreview } from "./theme-editor/ThemePreview";

const STAGE_W = 1000;
const STAGE_H = 600;

interface Props {
  pkg: ThemePackage;
  scheme: Scheme;
}

/** The theme editor's drawing of the client, scaled down to a card. */
export function ThemeMiniature({ pkg, scheme }: Props) {
  const vars = useMemo(() => previewVars(pkg, scheme), [pkg, scheme]);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.2);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(el.clientWidth / STAGE_W || 0.2);
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={box} className="tg-mini" aria-hidden="true">
      <div className="tg-mini-stage" style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }} inert>
        <ThemePreview vars={vars} scheme={scheme} chips={null} />
      </div>
    </div>
  );
}
