import { useTranslation } from "react-i18next";
import { formatDate } from "@wavvon/core";
import { Avatar } from "../../Avatar";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";
import { hubErrorText } from "../../../utils/hubErrorText";

export interface BlockedRow {
  pubkey: string;
  name: string;
  /** Unix seconds; 0 when this client never recorded when. */
  since: number;
}

/** "Utenti bloccati": who you have blocked, each with Unblock (immediate). */
export function BlockedCard({ rows, notMember, error, onUnblock }: {
  rows: BlockedRow[];
  /** The selected account has no presence on this hub, so there is nothing to list. */
  notMember?: string | null;
  error?: string | null;
  onUnblock: (pubkey: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("settings.privacy.page.blocked")}</h2>
      <SettingsCard>
        {notMember && <p className="muted vs-row">{notMember}</p>}
        {!notMember && rows.length === 0 && <p className="md-empty">{t("settings.account.blocked_users.empty")}</p>}
        {rows.map((b) => (
          <SettingsListRow
            key={b.pubkey}
            lead={<Avatar name={b.name} pubkey={b.pubkey} size={36} />}
            title={b.name}
            description={b.since > 0 ? t("settings.privacy.page.blocked_on", { date: formatDate(b.since, { day: "numeric", month: "long" }) }) : undefined}
          >
            <button type="button" className="btn-small" onClick={() => onUnblock(b.pubkey)}>{t("settings.privacy.page.unblock")}</button>
          </SettingsListRow>
        ))}
      </SettingsCard>
      {error && <p className="vs-error" role="alert">{hubErrorText(error)}</p>}
    </div>
  );
}
