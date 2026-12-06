import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { MemberAdminInfo, RoleInfo, User } from "../../types";
import { Avatar } from "../Avatar";
import { SmallMenu, type SmallMenuItem } from "../settings/SmallMenu";
import { roleChipStyle } from "./peopleFormat";

interface Props {
  member: MemberAdminInfo;
  profile?: User;
  /** The roles shown as labels: the saved ones, or the draft's. */
  roles: RoleInfo[];
  /** The line under the name. */
  status: string;
  /** The status is a warning (muted, voice taken away). */
  warn: boolean;
  /** A ban-list history mark, when another hub listed them. */
  mark?: ReactNode;
  /** Absent when the viewer may not give roles. */
  onRoles?: () => void;
  rolesOpen: boolean;
  menu: SmallMenuItem[];
  busy: boolean;
  /** What a button opened under the row: the roles or the certificate. */
  panel?: ReactNode;
  /** Alliance roles this hub vouches they hold, after the hub's own. */
  allianceRoles?: { id: string; name: string; colour: string | null; alliance: string }[];
}

/** One person in H-Membri: who, since when, their roles, and Ruoli / Azioni. */
export function MemberRow({ member, profile, roles, status, warn, mark, onRoles, rolesOpen, menu, busy, panel, allianceRoles }: Props) {
  const { t } = useTranslation();
  const name = member.display_name || t("hub.admin.members.pending.no_name");
  return (
    <div className="vs-row-group pp-member">
      <div className="vs-row">
        <div className="vs-row-main">
          <span className="member-admin-avatar">
            <Avatar src={profile?.avatar} name={member.display_name} pubkey={member.public_key} size={30} />
            {profile?.online && <span className="member-admin-presence" aria-label={t("hub.admin.members.online")} />}
          </span>
          <div className="vs-row-text pp-member-text">
            <span className="vs-row-title" title={member.public_key}>{name}</span>
            <span className={`vs-row-desc${warn ? " pp-warn" : ""}`}>{status}</span>
            {mark}
          </div>
          <span className="pp-chips">
            {roles.map((r) => (
              <span key={r.id} className="pp-chip" style={roleChipStyle(r.color)}>{r.icon ? `${r.icon} ` : ""}{r.name}</span>
            ))}
            {allianceRoles?.map((r) => (
              <span key={r.id} className="pp-chip" style={roleChipStyle(r.colour)} title={r.alliance}>{r.name}</span>
            ))}
          </span>
        </div>
        <div className="vs-row-control st-actions">
          {onRoles && (
            <button type="button" className="btn-small" aria-expanded={rolesOpen} disabled={busy} onClick={onRoles}>
              {t("hub.admin.people.members.roles")}
            </button>
          )}
          <SmallMenu label={t("hub.admin.people.members.actions")} items={menu.map((i) => ({ ...i, disabled: i.disabled || busy }))} />
        </div>
      </div>
      {panel && <div className="vs-row-extra">{panel}</div>}
    </div>
  );
}
