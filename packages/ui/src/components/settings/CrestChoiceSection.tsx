import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WornCrest } from "../../types";
import { CrestMark } from "../users/CrestMark";

export interface CrestChoiceActions {
  /** The crests this member could wear, one per hub that gives one. */
  loadOptions: () => Promise<WornCrest[]>;
  /** The chosen hub's URL, "" for none, null when never chosen. */
  getChoice: () => Promise<string | null>;
  /** Stores the choice and tells every hub that shows crests. */
  setChoice: (hubUrl: string) => Promise<void>;
}

/** Settings › Profile: which hub's crest to wear on every other hub
 *  (hub-crest.md). One choice, synced, applied wherever crests show. */
export function CrestChoiceSection({ actions }: { actions: CrestChoiceActions }) {
  const { t } = useTranslation();
  const [options, setOptions] = useState<WornCrest[] | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all([actions.loadOptions(), actions.getChoice()]).then(([o, c]) => {
      if (!live) return;
      setOptions(o);
      setChoice(c ?? "");
    }).catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => { live = false; };
  }, [actions]);

  async function choose(url: string) {
    const prev = choice;
    setChoice(url);
    setBusy(true);
    setError(null);
    try {
      await actions.setChoice(url);
    } catch (e) {
      setChoice(prev);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settings-section crest-choice">
      <h2>{t("crest.choice.title")}</h2>
      <p className="muted">{t("crest.choice.hint")}</p>
      {error && <p className="error-text">{error}</p>}
      {!options && !error && <p className="muted">{t("crest.choice.loading")}</p>}
      {options && (
        <div role="radiogroup" aria-label={t("crest.choice.title")}>
          <label className="crest-choice-row">
            <input type="radio" name="crest-choice" checked={choice === ""} disabled={busy} onChange={() => void choose("")} />
            <span>{t("crest.choice.none")}</span>
          </label>
          {options.map((o) => (
            <label key={o.hub_url} className="crest-choice-row">
              <input type="radio" name="crest-choice" checked={choice === o.hub_url} disabled={busy} onChange={() => void choose(o.hub_url)} />
              <CrestMark card={false} crest={o} />
              <span className="crest-choice-hub">{o.hub_name}</span>
              {o.level_name && <span className="muted">{o.level_name}</span>}
            </label>
          ))}
          {options.length === 0 && <p className="muted">{t("crest.choice.empty")}</p>}
        </div>
      )}
    </div>
  );
}
