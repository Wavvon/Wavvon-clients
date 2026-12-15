import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { languageName } from "../../utils/hubCard";
import { addLanguage, languageOptions, matchLanguages, MAX_SPOKEN_LANGUAGES } from "../../utils/languagePicker";

interface Props {
  value: string[];
  onChange: (codes: string[]) => void;
  max?: number;
}

/** Spoken languages as removable chips, added by typing a name and picking a suggestion. */
export function LanguagePicker({ value, onChange, max = MAX_SPOKEN_LANGUAGES }: Props) {
  const { t, i18n } = useTranslation();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const options = useMemo(() => languageOptions(i18n.language), [i18n.language]);
  const full = value.length >= max;
  const matches = useMemo(() => matchLanguages(query, options, value), [query, options, value]);
  const typing = open && !full && query.trim() !== "";
  const showList = typing && matches.length > 0;
  const inputRef = useRef<HTMLInputElement>(null);
  const [place, setPlace] = useState<React.CSSProperties | null>(null);

  const reposition = useCallback(() => {
    const r = inputRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    const flip = below < 200 && r.top > below;
    setPlace({
      position: "fixed",
      left: Math.max(4, Math.min(r.left, window.innerWidth - Math.min(320, Math.max(r.width, 240)) - 4)),
      minWidth: r.width,
      maxWidth: 320,
      ...(flip
        ? { bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(240, r.top - 8) }
        : { top: r.bottom + 4, maxHeight: Math.min(240, below - 8) }),
    });
  }, []);

  useLayoutEffect(() => {
    if (!typing) return;
    reposition();
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [typing, reposition, matches.length]);

  function pick(code: string) {
    onChange(addLanguage(value, code, max));
    setQuery("");
    setActive(0);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && matches.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % matches.length);
    } else if (e.key === "ArrowUp" && matches.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a - 1 + matches.length) % matches.length);
    } else if (e.key === "Enter") {
      if (showList) {
        e.preventDefault();
        pick(matches[Math.min(active, matches.length - 1)].code);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.stopPropagation();
        setOpen(false);
      }
    } else if (e.key === "Backspace" && query === "" && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  }

  return (
    <>
      {value.map((code) => {
        const name = languageName(code, i18n.language);
        return (
          <span key={code} className="hce-chip">
            {name}
            <button
              type="button"
              className="hce-chip-x"
              aria-label={t("hub.admin.landing.languages_remove", { language: name })}
              onClick={() => onChange(value.filter((c) => c !== code))}
            >
              ×
            </button>
          </span>
        );
      })}
      <span className="hce-lang">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          className="hce-chip-input"
          value={query}
          disabled={full}
          autoComplete="off"
          aria-label={t("hub.admin.landing.languages")}
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList ? `${listId}-${Math.min(active, matches.length - 1)}` : undefined}
          title={full ? t("hub.admin.landing.languages_full", { max }) : undefined}
          placeholder={full ? t("hub.admin.landing.languages_full", { max }) : value.length === 0 ? t("hub.admin.landing.languages") : ""}
          onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
        {typing && place && createPortal(
          matches.length > 0 ? (
            <ul id={listId} className="st-menu-list hce-lang-list" style={place} role="listbox" aria-label={t("hub.admin.landing.languages")}>
              {matches.map((m, i) => (
                <li
                  key={m.code}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={i === active ? "active" : undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(m.code)}
                >
                  {m.name}
                  {m.englishName !== m.name && <span className="hce-lang-sub"> {m.englishName}</span>}
                  <span className="hce-lang-sub"> · {m.code}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="st-menu-list hce-lang-list" style={place} role="status">
              <p className="muted hce-lang-none">{t("hub.admin.landing.languages_none")}</p>
            </div>
          ),
          document.body,
        )}
      </span>
    </>
  );
}
