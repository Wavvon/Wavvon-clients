import { useTranslation } from "react-i18next";
import type { AllianceRole, RoleInfo } from "../../types";
import { roleChipStyle } from "./peopleFormat";

interface Props {
  roles: RoleInfo[];
  /** The ids the member holds in the draft. */
  held: string[];
  /** Only roles below the viewer's own highest can be given or taken (the hub's rule). */
  myMaxPriority: number;
  onToggle: (roleId: string) => void;
  /** Each alliance's roles, which this hub gives its own members. */
  alliances?: {
    groups: { id: string; name: string; roles: AllianceRole[] }[];
    held: string[];
    onToggle: (roleId: string) => void;
  };
}

/** Under a member's row after "Ruoli": every role, ticked when held. */
export function MemberRolesPanel({ roles, held, myMaxPriority, onToggle, alliances }: Props) {
  const { t } = useTranslation();
  const list = roles
    .filter((r) => r.id !== "builtin-everyone" && r.id !== "builtin-owner")
    .sort((a, b) => b.priority - a.priority);
  const groups = (alliances?.groups ?? []).filter((g) => g.roles.length > 0);
  if (list.length === 0 && groups.length === 0) return <p className="muted">{t("user.ctx.roles_empty")}</p>;
  return (
    <>
      <div className="pp-role-options" role="group" aria-label={t("hub.admin.people.members.roles")}>
        {list.map((r) => {
          const locked = r.priority >= myMaxPriority;
          return (
            <label key={r.id} className={`pp-role-option${held.includes(r.id) ? " on" : ""}`} title={locked ? t("hub.admin.roles.members_locked") : undefined}>
              <input type="checkbox" checked={held.includes(r.id)} disabled={locked} onChange={() => onToggle(r.id)} />
              <span className="pp-chip" style={roleChipStyle(r.color)}>{r.icon ? `${r.icon} ` : ""}{r.name}</span>
            </label>
          );
        })}
      </div>
      {alliances && groups.map((g) => (
        <div key={g.id} className="pp-role-group">
          <p className="pp-role-heading">{t("hub.admin.people.members.alliance_roles", { name: g.name })}</p>
          <div className="pp-role-options" role="group" aria-label={t("hub.admin.people.members.alliance_roles", { name: g.name })}>
            {g.roles.map((r) => (
              <label key={r.id} className={`pp-role-option${alliances.held.includes(r.id) ? " on" : ""}`}>
                <input type="checkbox" checked={alliances.held.includes(r.id)} onChange={() => alliances.onToggle(r.id)} />
                <span className="pp-chip" style={roleChipStyle(r.colour)}>{r.name}</span>
              </label>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
