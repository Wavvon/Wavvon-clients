import { useTranslation } from "react-i18next";
import type { BadgeDef, MemberAdminInfo } from "../../types";
import { SmallMenu } from "../settings/SmallMenu";
import { SettingsListRow } from "../settings/SettingsListRow";
import type { BadgeCatalogueActions } from "./BadgeCatalogueActions";
import { BadgeGrantPanel } from "./BadgeGrantPanel";

interface Props {
  def: BadgeDef;
  members: MemberAdminInfo[];
  actions: BadgeCatalogueActions;
  granting: boolean;
  onGrant: () => void;
  onGranted: () => void;
  onOpen: () => void;
  onToggleHidden: () => void;
  onDelete: () => void;
}

/** One badge in H-Badge: its label, how it is given and how many hold it,
 *  Assegna (opening under the row) and Altro. */
export function BadgeListRow({ def, members, actions, granting, onGrant, onGranted, onOpen, onToggleHidden, onDelete }: Props) {
  const { t } = useTranslation();
  const held = Object.values(def.holders).reduce((a, b) => a + b, 0);
  const hand = def.rule === "manual" && !def.program_pubkey;
  const how = def.program_pubkey
    ? t("hub.admin.people.badges.by_program")
    : hand
      ? t("hub.admin.people.badges.by_hand")
      : def.levels.length > 1
        ? `${t("hub.admin.people.badges.automatic")} · ${t("hub.admin.people.badges.levels", { count: def.levels.length })}`
        : t("hub.admin.people.badges.automatic");
  const desc = [how, t("hub.admin.people.badges.holders", { count: held }), ...(def.hidden ? [t("hub.admin.badges.hidden")] : [])].join(" · ");
  return (
    <SettingsListRow
      className={def.hidden ? "pp-hidden" : undefined}
      lead={<span className="pp-badge-chip">{def.icon ? `${def.icon} ` : ""}{def.name}</span>}
      title={def.name}
      description={desc}
      extra={granting && hand ? <BadgeGrantPanel def={def} members={members} actions={actions} onDone={onGranted} /> : undefined}
    >
      <button
        type="button"
        className="btn-small"
        aria-expanded={granting}
        disabled={!hand}
        title={hand ? undefined : t("hub.admin.people.badges.grant_auto")}
        onClick={onGrant}
      >
        {t("hub.admin.people.badges.grant")}
      </button>
      <SmallMenu
        label={t("hub.admin.people.badges.more")}
        items={[
          { label: t("hub.admin.people.badges.holders_open"), onSelect: onOpen },
          { label: t(def.hidden ? "hub.admin.badges.show" : "hub.admin.badges.hide"), onSelect: onToggleHidden },
          { label: t("hub.admin.badges.delete"), danger: true, separated: true, onSelect: onDelete },
        ]}
      />
    </SettingsListRow>
  );
}
