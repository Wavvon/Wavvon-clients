import { useTranslation } from "react-i18next";
import type { DraftState } from "./SettingsDraft";

/**
 * The one Save for a settings page (Wavvon-clients#567). It sits sticky at the
 * end of the scrolling content, so while it shows it also takes its own height
 * there and never covers the last field. It appears on the first edit and goes
 * after Save (showing "Saved" for a moment) or Cancel.
 */
export function SaveNotice({ state }: { state: DraftState }) {
  const { t } = useTranslation();
  if (!state.dirty && !state.saved) return null;
  return (
    <div
      key={state.flash}
      className={`settings-save-notice${state.flash ? " flash" : ""}`}
      role="region"
      aria-label={t("settings.draft.unsaved")}
    >
      <span className="settings-save-notice-dot" aria-hidden="true" />
      <span className="settings-save-notice-text" role="status">
        {state.error
          ? <span className="error-text">{state.error}</span>
          : !state.dirty
            ? t("settings.draft.saved")
            : state.flash
              ? t("settings.draft.leave")
              : t("settings.draft.unsaved")}
      </span>
      {state.dirty && (
        <>
          <button type="button" className="btn-secondary btn-small" onClick={state.onCancel} disabled={state.saving}>
            {t("settings.draft.cancel")}
          </button>
          <button type="button" className="btn-primary btn-small" onClick={state.onSave} disabled={state.saving}>
            {state.saving ? t("settings.draft.saving") : t("settings.draft.save")}
          </button>
        </>
      )}
    </div>
  );
}
