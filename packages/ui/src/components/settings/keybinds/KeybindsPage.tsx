import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";
import {
  KEYBIND_ACTIONS,
  KEYBIND_LABEL,
  conflictOf,
  formatBinding,
  isReserved,
  type KeybindAction,
} from "../../../keybinds/keybinds";
import { KeyRecorder } from "../../../keybinds/recorder";
import { appOwner, takenBy, useTakenKeys } from "../../../keybinds/takenKeys";
import type { KeybindingsState } from "../../../keybinds/useKeybindings";

interface Props {
  keybindings: KeybindingsState;
}

/** Settings → Keybinds (Wavvon-clients#727): change, clear and reset each app
 *  shortcut. The voice keys stay in Voice and video. */
export function KeybindsPage({ keybindings }: Props) {
  const { t } = useTranslation();
  const { bindings, overrides, setBinding, resetBinding, resetAll } = keybindings;
  const [recording, setRecording] = useState<KeybindAction | null>(null);
  const [error, setError] = useState<{ action: KeybindAction; text: string } | null>(null);
  const recorder = useRef<KeyRecorder | null>(null);
  const inUse = useTakenKeys();

  useEffect(() => {
    if (!recording) return;
    recorder.current = new KeyRecorder();
    const action = recording;
    function settle(outcome: ReturnType<KeyRecorder["down"]>) {
      if (!outcome) return;
      setRecording(null);
      if (outcome.kind === "cancel") return;
      if (outcome.kind === "too_many") {
        setError({ action, text: t("settings.keybinds.error.too_many") });
        return;
      }
      if (isReserved(outcome.binding)) {
        setError({ action, text: t("settings.keybinds.error.reserved", { keys: formatBinding(outcome.binding) }) });
        return;
      }
      const taken = conflictOf(bindings, outcome.binding, action);
      if (taken) {
        setError({ action, text: t("settings.keybinds.error.taken", { action: t(KEYBIND_LABEL[taken]) }) });
        return;
      }
      const voice = takenBy(inUse, outcome.binding, appOwner(action));
      if (voice) {
        setError({ action, text: t("settings.keybinds.error.taken", { action: voice.label }) });
        return;
      }
      setError(null);
      setBinding(action, outcome.binding);
    }
    // Capture phase, swallowed: while recording, no key reaches the app's
    // own shortcuts or closes the settings.
    function onDown(e: KeyboardEvent) {
      e.preventDefault();
      e.stopPropagation();
      settle(recorder.current?.down(e) ?? null);
    }
    function onUp(e: KeyboardEvent) {
      e.preventDefault();
      e.stopPropagation();
      settle(recorder.current?.up(e) ?? null);
    }
    window.addEventListener("keydown", onDown, true);
    window.addEventListener("keyup", onUp, true);
    return () => {
      window.removeEventListener("keydown", onDown, true);
      window.removeEventListener("keyup", onUp, true);
    };
  }, [recording, bindings, setBinding, inUse, t]);

  return (
    <section>
      <h1>{t("settings.menu.user.keybinds")}</h1>
      <p className="vs-row-desc">{t("settings.keybinds.intro")}</p>
      <div className="vs-group">
        <SettingsCard>
          {KEYBIND_ACTIONS.map((action) => {
            const b = bindings[action];
            return (
              <SettingsListRow
                key={action}
                title={t(KEYBIND_LABEL[action])}
                description={error?.action === action ? <span className="kb-error" role="alert">{error.text}</span> : undefined}
              >
                <div className="kb-row-controls">
                  <kbd className="vs-keycap kb-keys" aria-live="polite">
                    {recording === action ? t("settings.keybinds.recording") : b ? formatBinding(b) : t("settings.keybinds.none")}
                  </kbd>
                  <button
                    type="button"
                    className="btn-small"
                    onClick={() => { setError(null); setRecording((r) => (r === action ? null : action)); }}
                  >
                    {recording === action ? t("settings.keybinds.cancel") : t("settings.keybinds.change")}
                  </button>
                  <button
                    type="button"
                    className="btn-small btn-secondary"
                    disabled={!b}
                    onClick={() => { setError(null); setBinding(action, null); }}
                  >
                    {t("settings.keybinds.clear")}
                  </button>
                  <button
                    type="button"
                    className="btn-small btn-secondary"
                    disabled={!(action in overrides)}
                    onClick={() => { setError(null); resetBinding(action); }}
                  >
                    {t("settings.keybinds.reset")}
                  </button>
                </div>
              </SettingsListRow>
            );
          })}
        </SettingsCard>
      </div>
      <button type="button" className="btn-secondary" disabled={Object.keys(overrides).length === 0} onClick={resetAll}>
        {t("settings.keybinds.reset_all")}
      </button>
    </section>
  );
}
