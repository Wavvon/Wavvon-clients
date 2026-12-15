import { useTranslation } from "react-i18next";
import type { Hub } from "../../types";
import { DEFAULT_CONTEXT } from "./profileDraft";

interface Props {
  context: string;
  onContext: (context: string) => void;
  hubs: Hub[];
  /** Hubs have their own card only for the account signed in. */
  canPickHub: boolean;
  dirtyContexts: string[];
  /** Hubs whose card is not the one for every hub. */
  ownHubs: string[];
  onBackToAll: (() => void) | null;
  clean: boolean;
  onCleanChange: (clean: boolean) => void;
}

/** "Scheda per [menu] ... Anteprima pulita [switch]". */
export function ProfileScopeBar({ context, onContext, hubs, canPickHub, dirtyContexts, ownHubs, onBackToAll, clean, onCleanChange }: Props) {
  const { t } = useTranslation();
  const mark = (id: string, label: string) => (dirtyContexts.includes(id) ? `${label} •` : label);
  return (
    <div className="pc-scope">
      <label htmlFor="profile-context-select">{t("settings.profile.scope.label")}</label>
      <select id="profile-context-select" value={context} onChange={(e) => onContext(e.target.value)}>
        <option value={DEFAULT_CONTEXT}>{mark(DEFAULT_CONTEXT, t("settings.profile.scope.all"))}</option>
        {canPickHub && hubs.map((h) => (
          <option key={h.hub_id} value={h.hub_id}>{mark(h.hub_id, h.hub_name || h.hub_url)}</option>
        ))}
      </select>
      {ownHubs.length > 0 && (
        <span className="muted pc-scope-note">
          {t("settings.profile.scope.own", { count: ownHubs.length, hubs: ownHubs.join(", ") })}
          {" · "}
          <button type="button" className="pc-link" disabled={!onBackToAll} onClick={onBackToAll ?? undefined}>
            {t("settings.profile.scope.back_to_all")}
          </button>
        </span>
      )}
      <span className="pc-scope-spacer" />
      <label className="muted pc-clean" htmlFor="profile-clean-preview">{t("settings.profile.preview.label")}</label>
      <input id="profile-clean-preview" type="checkbox" role="switch" className="roles-switch" checked={clean} onChange={(e) => onCleanChange(e.target.checked)} />
    </div>
  );
}
