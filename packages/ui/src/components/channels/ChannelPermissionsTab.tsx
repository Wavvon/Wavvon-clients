import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChannelAllianceRolePermissions, ChannelRoleOverwrites, ChannelRolePermissions, ChannelPermissionsResponse, RoleInfo } from "../../types";
import {
  overwritableIds, allianceGrantableIds, deriveRowStates, buildOverwritePayload, permissionSections,
  type TriState, type PermissionCatalogueEntry,
} from "../../utils/channelPermissions";
import { PermissionSections } from "../admin/PermissionSections";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

export interface ChannelPermissionsTabActions {
  getChannelPermissions: (channelId: string) => Promise<ChannelPermissionsResponse>;
  setChannelRolePermissions: (
    channelId: string,
    roleId: string,
    overwrites: ChannelRoleOverwrites,
  ) => Promise<ChannelRolePermissions>;
  clearChannelRolePermissions: (channelId: string, roleId: string) => Promise<void>;
  listRoles: () => Promise<RoleInfo[]>;
  /** The hub's permission catalogue. Absent, or rejected, means this hub does
   * not serve one — it is on the older snake_case ids, which share no spelling
   * with these, so there is nothing this build can offer and the list renders
   * empty rather than showing checkboxes the hub would refuse. */
  listPermissionCatalogue?: () => Promise<PermissionCatalogueEntry[]>;
}

interface Props {
  channelId: string;
  actions: ChannelPermissionsTabActions;
  /** Highest priority among the viewer's own roles. The hub rejects edits
   * to overwrites of any role at or above this rank (even for the owner,
   * whose own builtin-owner row trips the >= guard) — those rows render
   * read-only instead of 403ing. */
  myMaxPriority?: number;
}

function errorMessage(e: unknown): string {
  return errorText(e);
}

export function ChannelPermissionsTab({ channelId, actions, myMaxPriority }: Props) {
  const { t } = useTranslation();
  const [roles, setRoles] = useState<ChannelRolePermissions[] | null>(null);
  const [allianceRoles, setAllianceRoles] = useState<ChannelAllianceRolePermissions[]>([]);
  const [catalogue, setCatalogue] = useState<PermissionCatalogueEntry[]>([]);
  const [rolePriorities, setRolePriorities] = useState<Record<string, number> | null>(null);
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [rows, setRows] = useState<Record<string, TriState>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    actions
      .listRoles()
      .then((all) => {
        if (!cancelled) {
          setRolePriorities(Object.fromEntries(all.map((r) => [r.id, r.priority])));
        }
      })
      .catch(() => { /* priorities unknown — rows stay editable, hub still guards */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Without this the catalogue stays empty and the tab renders no rows at
  // all — every overwrite id comes from the hub now, so not asking for them
  // is an empty screen rather than a stale one.
  useEffect(() => {
    let cancelled = false;
    const load = actions.listPermissionCatalogue?.();
    if (!load) return;
    load
      .then((entries) => { if (!cancelled) setCatalogue(entries); })
      .catch(() => { /* hub too old to serve one — the empty list is the honest answer */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    actions
      .getChannelPermissions(channelId)
      .then((resp) => {
        if (cancelled) return;
        setRoles(resp.roles);
        setAllianceRoles(resp.alliance_roles ?? []);
        setSelectedRoleId((prev) => prev ?? resp.roles[0]?.role_id ?? null);
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId]);

  const selectedAlliance = allianceRoles.find((r) => r.role_id === selectedRoleId) ?? null;
  const selectedRole: ChannelRolePermissions | null = roles?.find((r) => r.role_id === selectedRoleId) ?? selectedAlliance;
  // Alliance roles have no rank here; what they may be given is narrower instead.
  const offeredIds = selectedAlliance ? allianceGrantableIds(catalogue) : overwritableIds(catalogue);
  const selectedLocked =
    selectedAlliance === null &&
    selectedRole !== null &&
    myMaxPriority !== undefined &&
    rolePriorities !== null &&
    (rolePriorities[selectedRole.role_id] ?? 0) >= myMaxPriority;

  useEffect(() => {
    if (selectedRole) setRows(deriveRowStates(selectedRole, offeredIds));
  }, [selectedRole?.role_id, selectedRole?.overwrites.allow.join(","), selectedRole?.overwrites.deny.join(","), catalogue.length]);

  function updateRoleInPlace(updated: ChannelRolePermissions) {
    setRoles((prev) => (prev ? prev.map((r) => (r.role_id === updated.role_id ? updated : r)) : prev));
    setAllianceRoles((prev) => prev.map((r) => (r.role_id === updated.role_id ? { ...r, ...updated } : r)));
  }

  async function handleSave() {
    if (!selectedRole) return;
    setSaving(true);
    setError(null);
    try {
      const payload = buildOverwritePayload(rows);
      const updated = await actions.setChannelRolePermissions(channelId, selectedRole.role_id, payload);
      updateRoleInPlace(updated);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1500);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    if (!selectedRole) return;
    setSaving(true);
    setError(null);
    try {
      await actions.clearChannelRolePermissions(channelId, selectedRole.role_id);
      const resp = await actions.getChannelPermissions(channelId);
      setRoles(resp.roles);
      setAllianceRoles(resp.alliance_roles ?? []);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="muted">{t("channel.permissions.loading")}</p>;

  return (
    <div>
      <p className="muted">{t("channel.permissions.hint")}</p>
      {error && <div className="error" style={{ marginBottom: "var(--space-2)" }}>{hubErrorText(error)}</div>}
      <div className="roles-layout">
        <div className="roles-list">
          {(roles ?? []).map((r) => (
            <button
              key={r.role_id}
              className={`role-list-item${selectedRoleId === r.role_id ? " active" : ""}`}
              onClick={() => setSelectedRoleId(r.role_id)}
            >
              <span className="role-list-name">{r.role_name}</span>
            </button>
          ))}
          {allianceRoles.map((r, i) => (
            <div key={`${r.alliance_id}:${r.role_id}`} className="role-list-alliance">
              {(i === 0 || allianceRoles[i - 1].alliance_id !== r.alliance_id) && (
                <p className="role-list-heading">{t("channel.permissions.alliance_group", { name: r.alliance_name })}</p>
              )}
              <button
                className={`role-list-item${selectedRoleId === r.role_id ? " active" : ""}`}
                onClick={() => setSelectedRoleId(r.role_id)}
              >
                <span className="role-list-name">{r.role_name}</span>
              </button>
            </div>
          ))}
        </div>
        <div className="roles-panel">
          {selectedRole ? (
            <>
              {selectedAlliance && (
                <p className="muted" style={{ fontSize: "var(--text-sm)", marginTop: 0 }}>
                  {t(selectedAlliance.builtin ? "channel.permissions.alliance_base_hint" : "channel.permissions.alliance_hint", { name: selectedAlliance.alliance_name })}
                </p>
              )}
              <PermissionSections
                sections={permissionSections(offeredIds, catalogue)}
                isSet={(permId) => (rows[permId] ?? "inherit") !== "inherit"}
                layout="rows"
                renderItem={(permId) => {
                const state = rows[permId] ?? "inherit";
                const inheritedAllow = selectedRole.inherited.includes(permId);
                const overridden = state !== "inherit";
                return (
                  <div
                    key={permId}
                    className="settings-row"
                    style={{ justifyContent: "space-between", alignItems: "center" }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      {overridden && <span className="status-dot" style={{ background: "var(--accent)" }} />}
                      {/* Labelled by id from the same catalog the roles screen
                          uses. An id this build has no label for shows as the
                          id: a hub newer than the client is a normal state
                          when every client is multi-hub, and hiding the row
                          would hide a permission that exists. */}
                      {t(`hub.admin.roles.perm.${permId}`, { defaultValue: permId })}
                      {state === "inherit" && (
                        <span className="muted" style={{ fontSize: "var(--text-xs)" }}>
                          {inheritedAllow
                            ? t("channel.permissions.inherited_allow")
                            : t("channel.permissions.inherited_deny")}
                        </span>
                      )}
                    </span>
                    <div style={{ display: "flex", gap: 4 }}>
                      <button
                        className={state === "inherit" ? "btn-primary" : "btn-secondary"}
                        disabled={selectedLocked}
                        onClick={() => setRows((prev) => ({ ...prev, [permId]: "inherit" }))}
                      >
                        {t("channel.permissions.inherit")}
                      </button>
                      <button
                        className={state === "allow" ? "btn-primary" : "btn-secondary"}
                        disabled={selectedLocked}
                        onClick={() => setRows((prev) => ({ ...prev, [permId]: "allow" }))}
                      >
                        {t("channel.permissions.allow")}
                      </button>
                      <button
                        className={state === "deny" ? "btn-primary" : "btn-secondary"}
                        disabled={selectedLocked}
                        onClick={() => setRows((prev) => ({ ...prev, [permId]: "deny" }))}
                      >
                        {t("channel.permissions.deny")}
                      </button>
                    </div>
                  </div>
                );
              }}
              />
              {selectedLocked ? (
                <p className="muted" style={{ fontSize: "var(--text-sm)", marginTop: "var(--space-2)" }}>
                  {t("channel.permissions.locked_rank")}
                </p>
              ) : (
                <div className="modal-actions">
                  <button className="btn-secondary" onClick={handleReset} disabled={saving}>
                    {t("channel.permissions.reset")}
                  </button>
                  <button onClick={handleSave} disabled={saving}>
                    {saving ? t("modal.saving") : savedFlash ? t("channel.permissions.saved") : t("modal.save")}
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="muted">{t("channel.permissions.no_roles")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
