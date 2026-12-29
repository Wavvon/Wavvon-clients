import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { CrestMark } from "../users/CrestMark";
import type { CrestDraft } from "./useCrestDraft";

/** The crest after the name; its ▾ picks which hub's crest to wear. */
export function ProfileCrestPicker({ crest, clean }: { crest: CrestDraft; clean: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useCloseOnEscape(() => setOpen(false), open);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const selected = crest.options.find((o) => o.hub_url === crest.choice);
  if (clean) return selected ? <CrestMark card={false} crest={selected} size={24} /> : null;

  function choose(url: string) {
    crest.setChoice(url);
    setOpen(false);
  }

  return (
    <span ref={root} className="pc-crest">
      <button type="button" className="pc-crest-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={t("crest.choice.title")} title={t("crest.choice.title")} onClick={() => setOpen((v) => !v)}>
        {selected ? <CrestMark card={false} crest={selected} size={24} /> : <span className="muted">{t("crest.choice.none_button")}</span>}
        <span className="pc-crest-caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul className="pc-menu" role="listbox" aria-label={t("crest.choice.title")}>
          <li role="option" aria-selected={crest.choice === ""}>
            <button type="button" onClick={() => choose("")}>{t("crest.choice.none")}</button>
          </li>
          {crest.options.map((o) => (
            <li key={o.hub_url} role="option" aria-selected={crest.choice === o.hub_url}>
              <button type="button" onClick={() => choose(o.hub_url)}>
                <CrestMark card={false} crest={o} />
                <span className="crest-choice-hub">{o.hub_name}</span>
                {o.level_name && <span className="muted">{o.level_name}</span>}
              </button>
            </li>
          ))}
          {crest.options.length === 0 && <li className="muted pc-menu-note">{t("crest.choice.empty")}</li>}
        </ul>
      )}
    </span>
  );
}
