import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ENGLISH } from "@wavvon/i18n";

const ROW = 54;
const OVERSCAN = 6;

interface Props {
  title: string;
  keys: string[];
  selected: string | null;
  strings: Record<string, string>;
  invalid: Set<string>;
  onSelect: (key: string) => void;
}

/** The keys of the current area or filter, windowed: the hub area alone has over a thousand. */
export function TranslationKeyList({ title, keys, selected, strings, invalid, onSelect }: Props) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(600);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setHeight(el.clientHeight || 600);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);

  useEffect(() => {
    const el = box.current;
    const at = selected ? keys.indexOf(selected) : -1;
    if (!el || at < 0) return;
    if (at * ROW < el.scrollTop) el.scrollTop = at * ROW;
    else if ((at + 1) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (at + 1) * ROW - el.clientHeight;
  }, [selected, keys]);

  const first = Math.max(0, Math.floor(top / ROW) - OVERSCAN);
  const last = Math.min(keys.length, Math.ceil((top + height) / ROW) + OVERSCAN);
  return (
    <div className="tr-keys">
      <span className="tr-keys-title">{title}</span>
      {keys.length === 0 && <p className="tr-empty">{t("translations.list.empty")}</p>}
      <div className="tr-keys-scroll" ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)} role="listbox" aria-label={title}>
        <div style={{ height: keys.length * ROW, position: "relative" }}>
          {keys.slice(first, last).map((key, i) => {
            const own = strings[key];
            return (
              <button
                key={key}
                type="button"
                role="option"
                aria-selected={key === selected}
                className={`tr-key${key === selected ? " selected" : ""}`}
                style={{ top: (first + i) * ROW, height: ROW }}
                onClick={() => onSelect(key)}
              >
                <span className="tr-mono tr-key-name">{key}</span>
                <span className="tr-key-text">
                  {ENGLISH[key]}
                  {invalid.has(key) && <> · <span className="tr-bad">{t("translations.list.invalid")}</span></>}
                  {own && !invalid.has(key) && <> · <span className="tr-muted">{own}</span></>}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
