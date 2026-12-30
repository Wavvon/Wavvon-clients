import { useState } from "react";
import { useTranslation } from "react-i18next";
import { permissionSections, type PermissionCatalogueEntry } from "../../utils/channelPermissions";
import { ChevronIcon } from "../Icons";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { SECTION_LABELS } from "./PermissionSections";

interface Props {
  /** The permissions offered for this role. */
  ids: string[];
  catalogue: PermissionCatalogueEntry[];
  granted: string[];
  /** Whether the viewer holds a permission: the hub refuses to give one they lack. */
  canGrant?: (permission: string) => boolean;
  onChange: (permissions: string[]) => void;
}

/** A role's permissions in sections, each with one switch for everything in it.
 *  Sections start closed; a search opens the ones it finds something in. */
export function RolePermissionList({ ids, catalogue, granted, canGrant = () => true, onChange }: Props) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const label = (id: string) => t(`hub.admin.roles.perm.${id}`, { defaultValue: id });
  const desc = (id: string) => (i18n.exists(`hub.admin.roles.perm_desc.${id}`) ? t(`hub.admin.roles.perm_desc.${id}`) : undefined);
  const setMany = (list: string[], on: boolean) =>
    onChange(on ? [...granted, ...list.filter((p) => !granted.includes(p) && canGrant(p))] : granted.filter((p) => !list.includes(p)));

  const needle = query.trim().toLowerCase();
  const matches = (id: string) => !needle || label(id).toLowerCase().includes(needle) || (desc(id) ?? "").toLowerCase().includes(needle);
  const sections = permissionSections(ids, catalogue)
    .map((s) => ({ ...s, shown: s.ids.filter(matches) }))
    .filter((s) => s.shown.length > 0);

  return (
    <div className="vs-group pp-perm-list">
      <input
        type="search"
        className="pp-perm-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("hub.admin.people.role.perm_search")}
        aria-label={t("hub.admin.people.role.perm_search")}
      />
      {sections.length === 0 && <p className="muted">{t("hub.admin.roles.perm_no_match")}</p>}
      {sections.map((s) => {
        const title = SECTION_LABELS[s.key] ? t(SECTION_LABELS[s.key]) : s.key;
        const isOpen = !!needle || sections.length === 1 || open.includes(s.key);
        const on = s.ids.filter((id) => granted.includes(id)).length;
        // During a search the switch acts on what is shown, not on rows out of sight.
        const shownOn = s.shown.filter((id) => granted.includes(id)).length;
        // With all it could give already on, the next click takes them away.
        const allGiven = s.shown.every((id) => granted.includes(id) || !canGrant(id));
        return (
          <SettingsCard key={s.key}>
            <div className="vs-row pp-perm-head">
              <button
                type="button"
                className="pp-perm-toggle"
                aria-expanded={isOpen}
                onClick={() => setOpen((list) => (list.includes(s.key) ? list.filter((k) => k !== s.key) : [...list, s.key]))}
              >
                <ChevronIcon size={14} dir={isOpen ? "down" : "right"} />
                <span className="vs-row-title">{title}</span>
                <span className="muted">{t("hub.admin.roles.section.count", { set: on, total: s.ids.length })}</span>
              </button>
              <div className="vs-row-control">
                <Switch
                  label={t("hub.admin.people.role.section_all", { section: title })}
                  checked={shownOn === s.shown.length}
                  mixed={shownOn > 0 && shownOn < s.shown.length}
                  disabled={shownOn === 0 && allGiven}
                  onChange={() => setMany(s.shown, !(shownOn > 0 && allGiven))}
                />
              </div>
            </div>
            {isOpen && s.shown.map((id) => {
              const locked = !canGrant(id);
              return (
                <SettingsListRow key={id} title={label(id)} description={locked ? t("hub.admin.people.role.perm_not_yours") : desc(id)}>
                  {/* One the role already has can still be taken away. */}
                  <Switch label={label(id)} checked={granted.includes(id)} disabled={locked && !granted.includes(id)} onChange={(v) => setMany([id], v)} />
                </SettingsListRow>
              );
            })}
          </SettingsCard>
        );
      })}
    </div>
  );
}
