import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { keyLabel } from "./keyLabel";

interface Props {
  value: string;
  onChange: (code: string) => void;
}

/** The key and "Cambia tasto": the next key pressed after the button becomes the key. */
export function PttKeyField({ value, onChange }: Props) {
  const { t } = useTranslation();
  const [listening, setListening] = useState(false);

  useEffect(() => {
    if (!listening) return;
    function onKey(e: KeyboardEvent) {
      e.preventDefault();
      // Capture phase: Escape here only cancels, it must not also close settings.
      e.stopPropagation();
      if (e.code !== "Escape") onChange(e.code);
      setListening(false);
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [listening, onChange]);

  return (
    <div className="vs-ptt-key">
      <kbd className="vs-keycap" aria-live="polite">{listening ? "…" : keyLabel(value)}</kbd>
      <button type="button" className="btn-small" onClick={() => setListening((v) => !v)}>
        {t("settings.ptt.change")}
      </button>
    </div>
  );
}
