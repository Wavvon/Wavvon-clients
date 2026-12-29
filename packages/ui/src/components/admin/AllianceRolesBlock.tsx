import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AllianceRole } from "../../types";
import { askConfirm } from "../ConfirmDialog";
import { SettingsListRow } from "../settings/SettingsListRow";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { ColorSwatchPicker } from "./ColorSwatchPicker";
import { allianceBaseRoleId, type AllianceRoleActions } from "./allianceRoleActions";
import { roleChipStyle } from "./peopleFormat";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

/** An unsaved change to one role; absent keys are untouched. */
export interface AllianceRoleEdit {
  name?: string;
  colour?: string | null;
}

/** A role the draft will create on Save. */
export interface NewAllianceRole {
  key: string;
  name: string;
  colour: string | null;
}

/** The roles part of one alliance's draft, held by the list page. */
export interface AllianceRolesDraft {
  edits: Record<string, AllianceRoleEdit>;
  setEdit: (roleId: string, edit: AllianceRoleEdit | null) => void;
  added: NewAllianceRole[];
  setAdded: (list: NewAllianceRole[]) => void;
  /** Bumped after a save, so the list is read again. */
  version: number;
  /** The saved list, so an edit back to it counts as no edit. */
  onLoaded: (roles: AllianceRole[]) => void;
}

interface SharedRef {
  id: string;
  name: string;
}

interface Props {
  allianceId: string;
  actions: AllianceRoleActions;
  /** Our shared channels, for what the base role may do in each. */
  shared: SharedRef[];
  draft: AllianceRolesDraft;
}

function errorMessage(e: unknown): string {
  return errorText(e);
}

/** The pill a role is drawn as; the base role is neutral. */
function RolePill({ name, colour }: { name: string; colour: string | null }) {
  return <span className="pp-chip lk-role-pill" style={roleChipStyle(colour)}>{name}</span>;
}

/** "Ruoli dell'alleanza" on H-Alleanza. Names and colours, and new roles, are
 *  part of the page's draft; removing a role happens at once, after asking,
 *  as it does on the hub's own Ruoli. */
export function AllianceRolesBlock({ allianceId, actions, shared, draft }: Props) {
  const { t } = useTranslation();
  const [roles, setRoles] = useState<AllianceRole[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [grants, setGrants] = useState<Record<string, string[] | null> | null>(null);

  async function load() {
    try {
      const list = await actions.list(allianceId);
      setRoles(list);
      draft.onLoaded(list);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allianceId, draft.version]);

  async function loadGrants() {
    const read = actions.channelPermissions;
    if (!read) return;
    const base = allianceBaseRoleId(allianceId);
    const entries = await Promise.all(
      shared.map(async (c) => {
        try {
          const resp = await read(c.id);
          const row = resp.alliance_roles?.find((r) => r.role_id === base);
          return [c.id, row ? row.effective : []] as const;
        } catch {
          // Could not ask: said as such, never read as "nothing granted".
          return [c.id, null] as const;
        }
      }),
    );
    setGrants(Object.fromEntries(entries));
  }

  function toggle(id: string) {
    const next = open === id ? null : id;
    setOpen(next);
    if (next === "base") void loadGrants();
  }

  async function remove(role: AllianceRole) {
    if (!(await askConfirm({
      title: t("hub.admin.links.alliance.roles.remove_confirm", { name: role.name }),
      body: t("hub.admin.links.alliance.roles.remove_desc"),
      confirmLabel: t("hub.admin.links.alliance.roles.remove"),
      danger: true,
    }))) return;
    setBusy(true);
    setError(null);
    try {
      await actions.remove(allianceId, role.id);
      draft.setEdit(role.id, null);
      setOpen(null);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const permLabel = (id: string) => t(`hub.admin.roles.perm.${id}`, { defaultValue: id });

  if (!roles) {
    return (
      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.links.alliance.roles.title")}</h2>
        {error ? <p className="vs-error" role="alert">{hubErrorText(error)}</p> : <p className="muted">{t("alliances.loading")}</p>}
      </div>
    );
  }

  const base = roles.find((r) => r.builtin);
  const named = roles.filter((r) => !r.builtin);

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("hub.admin.links.alliance.roles.title")}</h2>
      <SettingsCard>
        {base && (
          <SettingsListRow
            className="lk-role-row"
            lead={<RolePill name={t("alliance.role.base")} colour={null} />}
            title={t("hub.admin.links.alliance.roles.base_title")}
            description={t("hub.admin.links.alliance.roles.base_desc")}
            extra={open === "base" ? (
              <div className="lk-role-grants">
                {shared.length === 0 && <span className="vs-row-desc">{t("hub.admin.links.alliance.roles.base_no_channels")}</span>}
                {shared.map((c) => {
                  const g = grants?.[c.id];
                  return (
                    <span key={c.id} className="vs-row-desc">
                      <strong>{c.name}</strong>
                      {" · "}
                      {grants === null || g === undefined
                        ? t("alliances.loading")
                        : g === null
                          ? t("hub.admin.links.alliance.roles.base_unknown")
                          : g.length === 0
                            ? t("hub.admin.links.alliance.roles.base_nothing")
                            : g.map(permLabel).join(", ")}
                    </span>
                  );
                })}
                {shared.length > 0 && <span className="vs-row-desc">{t("hub.admin.links.alliance.roles.base_hint")}</span>}
              </div>
            ) : undefined}
          >
            <button type="button" className="btn-small" aria-expanded={open === "base"} onClick={() => toggle("base")}>
              {t("hub.admin.links.alliance.roles.permissions")}
            </button>
          </SettingsListRow>
        )}
        {named.map((r) => {
          const edit = draft.edits[r.id] ?? {};
          const name = edit.name ?? r.name;
          const colour = edit.colour !== undefined ? edit.colour : r.colour;
          return (
            <SettingsListRow
              key={r.id}
              className="lk-role-row"
              lead={<RolePill name={name.trim() || r.name} colour={colour} />}
              title={t("hub.admin.links.alliance.roles.counts", { here: r.holders_here, total: r.holders_total })}
              extra={open === r.id ? (
                <RoleEditor
                  name={name}
                  colour={colour}
                  onName={(v) => draft.setEdit(r.id, { ...edit, name: v })}
                  onColour={(v) => draft.setEdit(r.id, { ...edit, colour: v })}
                  onRemove={() => void remove(r)}
                  busy={busy}
                />
              ) : undefined}
            >
              <button type="button" className="btn-small" aria-expanded={open === r.id} onClick={() => toggle(r.id)}>
                {t("hub.admin.links.alliance.roles.edit")}
              </button>
            </SettingsListRow>
          );
        })}
        {draft.added.map((n) => (
          <SettingsListRow
            key={n.key}
            className="lk-role-row"
            lead={<RolePill name={n.name.trim() || t("hub.admin.links.alliance.roles.new_name")} colour={n.colour} />}
            title={t("hub.admin.links.alliance.roles.unsaved")}
            extra={(
              <RoleEditor
                name={n.name}
                colour={n.colour}
                onName={(v) => draft.setAdded(draft.added.map((x) => (x.key === n.key ? { ...x, name: v } : x)))}
                onColour={(v) => draft.setAdded(draft.added.map((x) => (x.key === n.key ? { ...x, colour: v } : x)))}
                onRemove={() => draft.setAdded(draft.added.filter((x) => x.key !== n.key))}
                busy={busy}
              />
            )}
          />
        ))}
        <div className="ct-add-row">
          <button
            type="button"
            className="btn-small"
            onClick={() => draft.setAdded([...draft.added, { key: `new-${Date.now()}-${draft.added.length}`, name: "", colour: null }])}
          >
            {t("hub.admin.links.alliance.roles.new")}
          </button>
        </div>
      </SettingsCard>
      <p className="lk-note">{t("hub.admin.links.alliance.roles.note")}</p>
      {error && <p className="vs-error" role="alert">{hubErrorText(error)}</p>}
    </div>
  );
}

interface EditorProps {
  name: string;
  colour: string | null;
  onName: (v: string) => void;
  onColour: (v: string | null) => void;
  onRemove: () => void;
  busy: boolean;
}

/** "Modifica": the name, the colour, and taking the role away. */
function RoleEditor({ name, colour, onName, onColour, onRemove, busy }: EditorProps) {
  const { t } = useTranslation();
  return (
    <div className="lk-role-editor">
      <label className="lk-role-field">
        <span className="vs-row-desc">{t("hub.admin.links.alliance.roles.name")}</span>
        <input
          type="text"
          className="lk-field"
          value={name}
          maxLength={40}
          placeholder={t("hub.admin.links.alliance.roles.new_name")}
          onChange={(e) => onName(e.target.value)}
        />
      </label>
      <div className="lk-role-field">
        <span className="vs-row-desc">{t("hub.admin.links.alliance.roles.colour")}</span>
        <ColorSwatchPicker value={colour} onChange={onColour} noColorLabel={t("hub.admin.links.alliance.roles.no_colour")} />
      </div>
      <div>
        <button type="button" className="btn-small danger" disabled={busy} onClick={onRemove}>
          {t("hub.admin.links.alliance.roles.remove")}
        </button>
      </div>
    </div>
  );
}
