import { useTranslation } from "react-i18next";
import type { DraftState } from "./SettingsDraft";

/**
 * The one Save for a settings page (Wavvon-clients#567, #580). It is docked at
 * the bottom of the content, below the scrolling area, so it never covers a
 * field. It appears on the first edit and goes after Save (showing "Saved" for
 * a moment) or Cancel. Leaving or closing while it shows is refused and the
 * notice says why.
 */
export function SaveNotice({ state }: { state: DraftState }) {
  const { t } = useTranslation();
  // A section may take its edits as saved while a hub has yet to answer.
  if (!state.dirty && !state.saved && !state.saving) return null;
  const count = t("settings.draft.count", { count: state.count });
  return (
    <div
      key={state.flash}
      className={`settings-save-notice${state.flash ? " flash" : ""}`}
      role="region"
      aria-label={t("settings.draft.unsaved")}
    >
      <span className="settings-save-notice-text" role="status">
        {state.error
          ? <span className="error-text">{state.error}</span>
          : !state.dirty
            ? t(state.saving ? "settings.draft.saving" : "settings.draft.saved")
            : state.flash
              ? `${count} · ${t("settings.draft.leave")}`
              : count}
      </span>
      {state.dirty && (
        <>
          <button type="button" className="settings-save-notice-cancel" onClick={state.onCancel} disabled={state.saving}>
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
