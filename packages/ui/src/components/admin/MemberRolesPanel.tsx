import { useTranslation } from "react-i18next";
import type { RoleInfo } from "../../types";
import { roleChipStyle } from "./peopleFormat";

interface Props {
  roles: RoleInfo[];
  /** The ids the member holds in the draft. */
  held: string[];
  /** Only roles below the viewer's own highest can be given or taken (the hub's rule). */
  myMaxPriority: number;
  onToggle: (roleId: string) => void;
}

/** Under a member's row after "Ruoli": every role, ticked when held. */
export function MemberRolesPanel({ roles, held, myMaxPriority, onToggle }: Props) {
  const { t } = useTranslation();
  const list = roles
    .filter((r) => r.id !== "builtin-everyone" && r.id !== "builtin-owner")
    .sort((a, b) => b.priority - a.priority);
  if (list.length === 0) return <p className="muted">{t("user.ctx.roles_empty")}</p>;
  return (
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
  );
}
