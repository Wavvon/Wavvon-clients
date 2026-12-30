import { useTranslation } from "react-i18next";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { RoleInfo } from "../../types";
import { safeRoleColor } from "../../utils/roleAppearance";
import { roleName } from "./peopleFormat";

interface Props {
  role: RoleInfo;
  sortable: boolean;
  /** null for @everyone, which everybody holds. */
  members: number | null;
  /** The role holds every permission the hub offers. */
  allPermissions: boolean;
  onOpen: () => void;
  /** Opens the role on its members; absent when they cannot be shown. */
  onOpenMembers?: () => void;
}

/** One role of H-Ruoli: handle, colour, name, what it is, and Modifica. */
export function RoleListItem({ role, sortable, members, allPermissions, onOpen, onOpenMembers }: Props) {
  const { t } = useTranslation();
  const s = useSortable({ id: role.id, disabled: !sortable });
  const color = safeRoleColor(role.color);
  const name = roleName(role) || t("hub.admin.roles.new_default");
  const memberText = members === null ? t("hub.admin.people.roles.everyone_members") : t("hub.admin.people.roles.members", { count: members });
  const parts = [
    allPermissions ? t("hub.admin.people.roles.all_permissions") : t("hub.admin.people.roles.permissions", { count: role.permissions.length }),
    ...(role.display_separately ? [t("hub.admin.people.roles.shown_apart")] : []),
  ];
  return (
    <div
      ref={s.setNodeRef}
      className="vs-row pp-role-row"
      style={{ transform: CSS.Transform.toString(s.transform), transition: s.transition, opacity: s.isDragging ? 0.4 : 1 }}
    >
      <div className="vs-row-main">
        {sortable ? (
          <span
            {...s.attributes}
            {...s.listeners}
            className="roles-row-handle"
            aria-label={t("hub.admin.roles.drag_role", { name: role.name })}
            title={t("hub.admin.roles.drag_role", { name: role.name })}
          >
            ⠿
          </span>
        ) : (
          <span className="roles-row-handle fixed" aria-hidden="true" />
        )}
        <div className="vs-row-text">
          <span className="vs-row-title">
            <span className="pp-dot" aria-hidden="true" style={{ background: color ?? "var(--text-faint)" }} />
            {role.icon ? `${role.icon} ` : ""}{name}
          </span>
          <span className="vs-row-desc">
            {onOpenMembers ? <button type="button" className="st-link" onClick={onOpenMembers}>{memberText}</button> : memberText}
            {" · "}{parts.join(" · ")}
          </span>
        </div>
      </div>
      <div className="vs-row-control">
        <button type="button" className="btn-small" onClick={onOpen} aria-label={t("hub.admin.people.roles.edit_aria", { name })}>
          {t("hub.admin.people.edit")}
        </button>
      </div>
    </div>
  );
}
