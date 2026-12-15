import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import { permissionSections, type PermissionCatalogueEntry } from "../../utils/channelPermissions";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { SECTION_LABELS } from "./PermissionSections";

/** The short list a role opens on: each row one switch, some covering two
 *  permissions the hub keeps apart (the full list still shows them apart). */
const ESSENTIALS: { key: string; ids: string[]; described: boolean }[] = [
  { key: "messages", ids: ["messages.manage"], described: true },
  { key: "mute_kick", ids: ["moderation.mute", "moderation.kick"], described: false },
  { key: "ban", ids: ["moderation.ban.temporary", "moderation.ban.permanent"], described: false },
  { key: "roles", ids: ["roles.manage"], described: true },
];

interface Props {
  /** The permissions offered for this role. */
  ids: string[];
  catalogue: PermissionCatalogueEntry[];
  granted: string[];
  onChange: (permissions: string[]) => void;
}

/** The Permessi section of H-Ruolo: the essentials, or every permission after "Mostra tutti". */
export function RolePermissionList({ ids, catalogue, granted, onChange }: Props) {
  const { t, i18n } = useTranslation();
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState("");
  const label = (id: string) => t(`hub.admin.roles.perm.${id}`, { defaultValue: id });
  const desc = (id: string) => (i18n.exists(`hub.admin.roles.perm_desc.${id}`) ? t(`hub.admin.roles.perm_desc.${id}`) : undefined);
  const setMany = (list: string[], on: boolean) =>
    onChange(on ? [...granted, ...list.filter((p) => !granted.includes(p))] : granted.filter((p) => !list.includes(p)));

  const needle = query.trim().toLowerCase();
  const essentials = ESSENTIALS.map((e) => ({ ...e, ids: e.ids.filter((id) => ids.includes(id)) })).filter((e) => e.ids.length > 0);
  const showAll = all || !!needle || essentials.length === 0;
  const matches = (id: string) => !needle || label(id).toLowerCase().includes(needle) || (desc(id) ?? "").toLowerCase().includes(needle);
  const sections = permissionSections(ids, catalogue)
    .map((s) => ({ ...s, shown: s.ids.filter(matches) }))
    .filter((s) => s.shown.length > 0);
  const count = ids.filter((id) => granted.includes(id)).length;

  const row = (id: string) => (
    <SettingsListRow key={id} title={label(id)} description={desc(id)}>
      <Switch label={label(id)} checked={granted.includes(id)} onChange={(v) => setMany([id], v)} />
    </SettingsListRow>
  );

  return (
    <div className="vs-group">
      <div className="pp-group-head">
        <h2 className="vs-group-title">{t("hub.admin.people.role.permissions")}</h2>
        <span className="pp-head-link">
          {t("hub.admin.people.role.count", { on: count, total: ids.length })}
          {essentials.length > 0 && (
            <>
              {" · "}
              <button type="button" className="st-link" aria-pressed={all} onClick={() => setAll((v) => !v)}>
                {t(all ? "hub.admin.people.role.show_essentials" : "hub.admin.people.role.show_all")}
              </button>
            </>
          )}
        </span>
      </div>
      <input
        type="search"
        className="pp-perm-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("hub.admin.people.role.perm_search")}
        aria-label={t("hub.admin.people.role.perm_search")}
      />
      <SettingsCard>
        {showAll ? (
          sections.length === 0 ? (
            <p className="muted st-field-row">{t("hub.admin.roles.perm_no_match")}</p>
          ) : (
            sections.map((s) => (
              <Fragment key={s.key}>
                {sections.length > 1 && (
                  <div className="pp-perm-section">{SECTION_LABELS[s.key] ? t(SECTION_LABELS[s.key]) : s.key}</div>
                )}
                {s.shown.map(row)}
              </Fragment>
            ))
          )
        ) : (
          essentials.map((e) => {
            const title = t(`hub.admin.people.perm.${e.key}`);
            return (
              <SettingsListRow key={e.key} title={title} description={e.described ? t(`hub.admin.people.perm_desc.${e.key}`) : undefined}>
                <Switch label={title} checked={e.ids.every((id) => granted.includes(id))} onChange={(v) => setMany(e.ids, v)} />
              </SettingsListRow>
            );
          })
        )}
      </SettingsCard>
    </div>
  );
}
