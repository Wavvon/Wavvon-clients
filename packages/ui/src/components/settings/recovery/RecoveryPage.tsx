import { useTranslation } from "react-i18next";
import type { RecoveryContactsSectionActions } from "../RecoveryContactsSection";
import { RecoveryHubSections } from "./RecoveryHubSections";

export interface RecoveryHubChoice {
  id: string;
  name: string;
}

interface Props {
  hubs: RecoveryHubChoice[];
  hubId: string | null;
  onHubChange: (hubId: string) => void;
  /** The actions for the chosen hub; a new object whenever the hub changes. */
  actions: RecoveryContactsSectionActions | null;
  /** Asked before the hub changes: true when unsaved edits keep it here. */
  refuseChange?: () => boolean;
}

/** U-Recupero: whom you trust to vouch for you, one hub at a time. */
export function RecoveryPage({ hubs, hubId, onHubChange, actions, refuseChange }: Props) {
  const { t } = useTranslation();
  const hub = hubs.find((h) => h.id === hubId);
  return (
    <section>
      <h1>{t("settings.menu.user.recovery")}</h1>
      <p className="st-lead">{t("settings.recovery.page.lead")}</p>
      <div className="st-hub-pick">
        <label htmlFor="recovery-hub">{t("settings.recovery.page.hub")}</label>
        <select id="recovery-hub" value={hubId ?? ""} disabled={hubs.length === 0} onChange={(e) => { if (!refuseChange?.()) onHubChange(e.target.value); }}>
          {hubs.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
        </select>
      </div>
      {hub && actions && <RecoveryHubSections key={hub.id} hubName={hub.name} actions={actions} />}
    </section>
  );
}
