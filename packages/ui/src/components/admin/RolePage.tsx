import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { MemberAdminInfo, RoleCategory, RoleInfo } from "../../types";
import type { PermissionCatalogueEntry } from "../../utils/channelPermissions";
import { safeRoleColor } from "../../utils/roleAppearance";
import { Avatar } from "../Avatar";
import { EmojiPicker } from "../content/EmojiPicker";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { RolePermissionList } from "./RolePermissionList";
import type { RoleDraft } from "./roleDraft";

const SWATCHES = ["#27ae60", "#2980b9", "#f39c12", "#e74c3c", "#8e44ad"];

export type RoleTab = "permissions" | "appearance" | "members";

interface Props {
  /** With the draft applied. */
  role: RoleInfo;
  tab: RoleTab;
  onTab: (tab: RoleTab) => void;
  /** Not on the hub yet: it is made when the page is saved. */
  isNew?: boolean;
  /** Names a group for this role, made with the save. Absent on a hub without role categories. */
  onNewGroup?: (name: string) => void;
  /** null for @everyone. */
  memberCount: number | null;
  showAppearance: boolean;
  /** The hub has `roles.talkpower`; without it the field is shown disabled with the reason. */
  talkPower: boolean;
  /** Absent on a hub without role categories. */
  categories?: RoleCategory[];
  onDraft: (patch: RoleDraft) => void;
  permissionIds: string[];
  catalogue: PermissionCatalogueEntry[];
  /** Whether the viewer holds a permission, and so can give it. */
  canGrant?: (permission: string) => boolean;
  membersPanel?: {
    members: MemberAdminInfo[];
    /** Public keys holding the role in the draft. */
    holders: string[];
    /** False when the role is at or above the viewer's own rank. */
    canEdit: boolean;
    onChange: (holders: string[]) => void;
  };
  onDelete?: () => void;
}

/** The hub's bound for a role's talk power (`MAX_TALK_POWER`). */
export const MAX_TALK_POWER = 1_000_000;

/** A typed value as a talk power the hub accepts: a whole number within its bounds. */
export function clampTalkPower(text: string): number {
  const n = Math.floor(Number(text));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, MAX_TALK_POWER);
}

const nameOf = (m: MemberAdminInfo) => m.display_name || m.public_key.slice(0, 8);

/** The value of the "+ New group" entry of the group menu. */
const ADD_GROUP = "+";

/** H-Ruolo: one role, second level of Ruoli, on three tabs. Everything here is part of the draft. */
export function RolePage({ role, tab, onTab, isNew, onNewGroup, memberCount, showAppearance, talkPower, categories, onDraft, permissionIds, catalogue, canGrant, membersPanel, onDelete }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [groupName, setGroupName] = useState<string | null>(null);
  const color = safeRoleColor(role.color);
  const custom = color && !SWATCHES.includes(color.toLowerCase()) ? color : null;
  const holders = membersPanel ? membersPanel.members.filter((m) => membersPanel.holders.includes(m.public_key)) : [];
  const needle = query.trim().toLowerCase();
  const candidates = membersPanel && needle
    ? membersPanel.members.filter((m) => !membersPanel.holders.includes(m.public_key) && nameOf(m).toLowerCase().includes(needle)).slice(0, 8)
    : [];

  const tabs: { id: RoleTab; label: string }[] = [
    { id: "permissions", label: t("hub.admin.people.role.permissions") },
    ...(showAppearance ? [{ id: "appearance" as const, label: t("hub.admin.people.role.appearance") }] : []),
    ...(membersPanel ? [{ id: "members" as const, label: t("hub.admin.people.role.members_tab", { count: holders.length }) }] : []),
  ];
  const shown = tabs.some((x) => x.id === tab) ? tab : "permissions";

  function addGroup() {
    const name = groupName?.trim();
    if (!name) return;
    onNewGroup?.(name);
    setGroupName(null);
  }

  return (
    <>
      <div className="pp-role-head">
        <span className="pp-dot" aria-hidden="true" style={{ background: color ?? "var(--text-faint)" }} />
        <p className="st-lead">
          {memberCount === null ? t("hub.admin.people.roles.everyone_members") : t("hub.admin.people.roles.members", { count: memberCount })}
          {" · "}
          {t("hub.admin.people.roles.permissions", { count: role.permissions.length })}
        </p>
        {onDelete && (
          <button type="button" className="btn-small danger" onClick={onDelete}>
            {t(isNew ? "hub.admin.people.role.discard" : "hub.admin.people.role.delete")}
          </button>
        )}
      </div>

      <div className="profile-tabs" role="tablist">
        {tabs.map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            aria-selected={shown === x.id}
            className={`profile-tab${shown === x.id ? " active" : ""}`}
            onClick={() => onTab(x.id)}
          >
            {x.label}
          </button>
        ))}
      </div>

      {shown === "appearance" && (
        <div className="vs-group" role="tabpanel" aria-label={t("hub.admin.people.role.appearance")}>
          <SettingsCard>
            <SettingsListRow title={t("hub.admin.people.role.name")}>
              <EmojiPicker onPick={(icon) => onDraft({ icon })} unicodeOnly buttonClassName="btn-small pp-icon-pick" />
              {role.icon && (
                <button type="button" className="btn-small" title={t("hub.admin.roles.clear_icon")} aria-label={t("hub.admin.roles.clear_icon")} onClick={() => onDraft({ icon: null })}>
                  {role.icon} ×
                </button>
              )}
              <input type="text" autoFocus={isNew} placeholder={t("hub.admin.roles.new_default")} aria-label={t("hub.admin.people.role.name")} value={role.name} onChange={(e) => onDraft({ name: e.target.value })} />
            </SettingsListRow>
            <SettingsListRow title={t("hub.admin.people.role.color")}>
              <span className="pp-swatches" role="radiogroup" aria-label={t("hub.admin.people.role.color")}>
                {SWATCHES.map((hex) => {
                  const on = color?.toLowerCase() === hex;
                  return (
                    <button
                      key={hex}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      className={`pp-swatch${on ? " on" : ""}`}
                      style={{ background: hex }}
                      title={on ? t("hub.admin.people.role.color_clear") : hex}
                      aria-label={hex}
                      onClick={() => onDraft({ color: on ? null : hex })}
                    />
                  );
                })}
                <label className={`pp-swatch pp-swatch-custom${custom ? " on" : ""}`} title={t("hub.admin.people.role.color_custom")} style={custom ? { background: custom } : undefined}>
                  <input type="color" aria-label={t("hub.admin.people.role.color_custom")} value={custom ?? "#888888"} onChange={(e) => onDraft({ color: e.target.value })} />
                </label>
              </span>
            </SettingsListRow>
            {categories && (
              <SettingsListRow title={t("hub.admin.people.role.group")}>
                <select
                  aria-label={t("hub.admin.people.role.group")}
                  value={groupName === null ? role.category_id ?? "" : ADD_GROUP}
                  onChange={(e) => {
                    if (e.target.value === ADD_GROUP) return setGroupName("");
                    setGroupName(null);
                    onDraft({ category_id: e.target.value || null });
                  }}
                >
                  <option value="">{t("hub.admin.people.roles.no_group")}</option>
                  {categories.slice().sort((a, b) => a.position - b.position).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  {onNewGroup && <option value={ADD_GROUP}>{t("hub.admin.people.roles.new_group")}</option>}
                </select>
              </SettingsListRow>
            )}
            {groupName !== null && (
              // Leaving the row keeps the name typed: Save must not drop it.
              <div className="st-field-row pp-toolbar" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) addGroup(); }}>
                <input
                  type="text"
                  autoFocus
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") addGroup();
                    if (e.key === "Escape") { e.stopPropagation(); setGroupName(null); }
                  }}
                  placeholder={t("hub.admin.people.roles.new_group_name")}
                  aria-label={t("hub.admin.people.roles.new_group_name")}
                />
                <button type="button" className="btn-small" disabled={!groupName.trim()} onMouseDown={(e) => e.preventDefault()} onClick={addGroup}>{t("hub.admin.people.add")}</button>
                <button type="button" className="btn-small" onMouseDown={(e) => e.preventDefault()} onClick={() => setGroupName(null)}>{t("hub.admin.crest.cancel")}</button>
              </div>
            )}
            <SettingsListRow title={t("hub.admin.people.role.apart")}>
              <Switch label={t("hub.admin.people.role.apart")} checked={!!role.display_separately} onChange={(v) => onDraft({ display_separately: v })} />
            </SettingsListRow>
            <SettingsListRow
              title={t("hub.admin.people.role.mentionable")}
              description={role.mentionable === undefined ? t("hub.admin.people.role.mentionable_unsupported") : t("hub.admin.people.role.mentionable_desc", { name: role.name || t("hub.admin.roles.new_default") })}
            >
              <Switch
                label={t("hub.admin.people.role.mentionable")}
                checked={!!role.mentionable}
                disabled={role.mentionable === undefined}
                onChange={(v) => onDraft({ mentionable: v })}
              />
            </SettingsListRow>
            <SettingsListRow
              title={t("hub.admin.people.role.talk_power")}
              description={talkPower ? t("hub.admin.people.role.talk_power_desc") : t("hub.admin.people.role.talk_power_unsupported")}
            >
              <input
                type="number"
                min={0}
                max={MAX_TALK_POWER}
                step={1}
                aria-label={t("hub.admin.people.role.talk_power")}
                value={role.talk_power ?? 0}
                disabled={!talkPower}
                onChange={(e) => onDraft({ talk_power: clampTalkPower(e.target.value) })}
              />
            </SettingsListRow>
          </SettingsCard>
        </div>
      )}

      {shown === "permissions" && (
        <div role="tabpanel" aria-label={t("hub.admin.people.role.permissions")}>
          <RolePermissionList ids={permissionIds} catalogue={catalogue} canGrant={canGrant} granted={role.permissions} onChange={(permissions) => onDraft({ permissions })} />
        </div>
      )}

      {membersPanel && shown === "members" && (
        <div className="vs-group" role="tabpanel" aria-label={t("hub.admin.people.role.members")}>
          <SettingsCard>
            {holders.length === 0 && <p className="muted st-field-row">{t("hub.admin.people.role.no_members")}</p>}
            {holders.map((m) => (
              <SettingsListRow key={m.public_key} lead={<Avatar name={m.display_name} pubkey={m.public_key} size={30} />} title={nameOf(m)}>
                {membersPanel.canEdit && (
                  <button
                    type="button"
                    className="btn-small"
                    aria-label={t("hub.admin.roles.member_remove_aria", { name: nameOf(m) })}
                    onClick={() => membersPanel.onChange(membersPanel.holders.filter((pk) => pk !== m.public_key))}
                  >
                    {t("hub.admin.people.role.remove_member")}
                  </button>
                )}
              </SettingsListRow>
            ))}
            {membersPanel.canEdit ? (
              <div className="st-field-row pp-member-add">
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("hub.admin.people.role.add_member")}
                  aria-label={t("hub.admin.people.role.add_member")}
                />
                {candidates.length > 0 && (
                  <ul className="st-menu-list pp-suggest" role="listbox">
                    {candidates.map((m) => (
                      <li key={m.public_key} role="none">
                        <button
                          type="button"
                          role="option"
                          aria-selected={false}
                          onClick={() => { membersPanel.onChange([...membersPanel.holders, m.public_key]); setQuery(""); }}
                        >
                          {nameOf(m)}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <p className="muted st-field-row">{t("hub.admin.roles.members_locked")}</p>
            )}
          </SettingsCard>
        </div>
      )}
    </>
  );
}
