import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { SharedChannel } from "../../types";
import { SettingsListRow } from "../settings/SettingsListRow";
import { SettingsCard } from "../settings/voice/SettingsCard";

export interface AllyChannelGroup {
  key: string;
  name: string;
  tile: ReactNode;
  channels: SharedChannel[];
}

interface Props {
  groups: AllyChannelGroup[];
  typeLabel: (s: SharedChannel) => string;
}

/** What the other hubs of an alliance share into it, one card per hub. Read
 *  only: a hub takes back its own channels, and only on its own page. */
export function AllyChannelsBlock({ groups, typeLabel }: Props) {
  const { t } = useTranslation();
  const nameOf = new Map(groups.flatMap((g) => g.channels.map((c) => [c.channel_id, c.channel_name] as const)));
  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("hub.admin.links.alliance.allies_channels")}</h2>
      {groups.length === 0 && (
        <SettingsCard>
          <p className="muted md-empty">{t("hub.admin.links.alliance.allies_empty")}</p>
        </SettingsCard>
      )}
      {groups.map((g) => (
        <div key={g.key} className="lk-ally-group">
          <div className="lk-ally-head">
            {g.tile}
            <span className="lk-ally-name">{g.name}</span>
            <span className="vs-row-desc">{t("hub.admin.links.alliance.allies_count", { count: g.channels.length })}</span>
          </div>
          <SettingsCard>
            {g.channels.map((s) => {
              const parent = s.parent_id ? nameOf.get(s.parent_id) : undefined;
              return (
                <SettingsListRow
                  key={s.channel_id}
                  lead={<span className="lk-channel-icon" aria-hidden="true">{s.is_category ? "▾" : s.channel_type === "voice" ? "🔈" : "#"}</span>}
                  title={s.channel_name}
                  description={parent ? t("hub.admin.links.alliance.channel_in", { type: typeLabel(s), category: parent }) : typeLabel(s)}
                />
              );
            })}
          </SettingsCard>
        </div>
      ))}
      <p className="lk-note">{t("hub.admin.links.alliance.allies_note")}</p>
    </div>
  );
}
