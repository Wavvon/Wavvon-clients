import { useTranslation } from "react-i18next";
import type { RoleCategory } from "../../types";
import { EmojiPicker } from "../content/EmojiPicker";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { ColorSwatchPicker } from "./ColorSwatchPicker";
import type { RoleCategoryUpdate } from "./RolesSection";

interface Props {
  /** With the draft applied. */
  category: RoleCategory;
  canUp: boolean;
  canDown: boolean;
  onEdit: (patch: RoleCategoryUpdate) => void;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
  onDone: () => void;
}

/** "Rinomina gruppo" opens this under the group's title: its name, and the
 *  icon, colour, place and removal a group also has. Part of the draft, except
 *  removal. */
export function RoleGroupEditor({ category, canUp, canDown, onEdit, onMove, onDelete, onDone }: Props) {
  const { t } = useTranslation();
  return (
    <SettingsCard className="pp-group-editor">
      <div className="st-field-row">
        <input
          type="text"
          autoFocus
          value={category.name}
          onChange={(e) => onEdit({ name: e.target.value })}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") onDone(); }}
          aria-label={t("hub.admin.roles.cat.rename", { name: category.name })}
        />
        <button type="button" className="btn-small" onClick={onDone}>{t("hub.admin.roles.cat.ok")}</button>
      </div>
      <div className="vs-row">
        <span className="vs-row-title">{t("hub.admin.roles.icon_label")}</span>
        <span className="st-row-detail">
          {category.icon && <span aria-hidden="true">{category.icon}</span>}
          <EmojiPicker onPick={(icon) => onEdit({ icon })} unicodeOnly />
          {category.icon && <button type="button" className="btn-small" onClick={() => onEdit({ icon: null })}>{t("hub.admin.roles.clear_icon")}</button>}
        </span>
      </div>
      <div className="vs-row">
        <span className="vs-row-title">{t("hub.admin.people.role.color")}</span>
        <ColorSwatchPicker value={category.color} noColorLabel={t("hub.admin.role_categories.no_color")} onChange={(c) => onEdit({ color: c })} />
      </div>
      <div className="vs-row">
        <span className="st-row-detail">
          <button type="button" className="btn-small" disabled={!canUp} onClick={() => onMove(-1)}>{t("hub.admin.people.roles.move_up")}</button>
          <button type="button" className="btn-small" disabled={!canDown} onClick={() => onMove(1)}>{t("hub.admin.people.roles.move_down")}</button>
        </span>
        <button type="button" className="btn-small danger" onClick={onDelete}>{t("hub.admin.people.roles.delete_group")}</button>
      </div>
    </SettingsCard>
  );
}
