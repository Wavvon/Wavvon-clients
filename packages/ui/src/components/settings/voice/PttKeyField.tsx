import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { keyLabel } from "./keyLabel";
import { canonical } from "../../../keybinds/keybinds";
import { PTT_OWNER, takenBy, useTakenKeys } from "../../../keybinds/takenKeys";
import { hubErrorText } from "../../../utils/hubErrorText";

interface Props {
  value: string;
  onChange: (code: string) => void;
}

/** The key and "Cambia tasto": the next key pressed after the button becomes the key. */
export function PttKeyField({ value, onChange }: Props) {
  const { t } = useTranslation();
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inUse = useTakenKeys();

  useEffect(() => {
    if (!listening) return;
    function onKey(e: KeyboardEvent) {
      e.preventDefault();
      // Capture phase: Escape here only cancels, it must not also close settings.
      e.stopPropagation();
      setListening(false);
      if (e.code === "Escape") return;
      const taken = takenBy(inUse, canonical([e.code]), PTT_OWNER);
      if (taken) {
        setError(t("settings.keybinds.error.taken", { action: taken.label }));
        return;
      }
      setError(null);
      onChange(e.code);
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [listening, onChange, inUse, t]);

  return (
    <div className="vs-ptt-key">
      <kbd className="vs-keycap" aria-live="polite">{listening ? "…" : keyLabel(value)}</kbd>
      <button type="button" className="btn-small" onClick={() => setListening((v) => !v)}>
        {t("settings.ptt.change")}
      </button>
      {error && <span className="kb-error" role="alert">{hubErrorText(error)}</span>}
    </div>
  );
}
