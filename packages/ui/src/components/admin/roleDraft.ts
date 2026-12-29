import type { RoleInfo } from "../../types";

/** Unsaved edits to one role. Absent keys are untouched. */
export interface RoleDraft {
  name?: string;
  permissions?: string[];
  color?: string | null;
  icon?: string | null;
  category_id?: string | null;
  display_separately?: boolean;
  mentionable?: boolean;
  talk_power?: number;
}

/** The role being written before its first save: only the page knows it. */
export const NEW_ROLE_ID = "new-role";
export const NEW_ROLE: RoleInfo = { id: NEW_ROLE_ID, name: "", permissions: [], priority: 1, display_separately: false, talk_power: 0 } as unknown as RoleInfo;

/** The new role as this hub would answer it: a field its roles lack is one it does not support. */
export function blankRole(roles: RoleInfo[] | null): RoleInfo {
  const known = (k: "mentionable" | "talk_power") => !roles?.length || roles.some((r) => r[k] !== undefined);
  return { ...NEW_ROLE, mentionable: known("mentionable") ? false : undefined, talk_power: known("talk_power") ? 0 : undefined } as RoleInfo;
}

/** The role as it reads with its unsaved edits. */
export function withDraft(r: RoleInfo, d: RoleDraft | undefined): RoleInfo {
  if (!d) return r;
  return {
    ...r,
    name: d.name ?? r.name,
    color: d.color !== undefined ? d.color : r.color,
    icon: d.icon !== undefined ? d.icon : r.icon,
    category_id: d.category_id !== undefined ? d.category_id : r.category_id,
    display_separately: d.display_separately ?? r.display_separately,
    mentionable: d.mentionable ?? r.mentionable,
    talk_power: d.talk_power ?? r.talk_power,
    permissions: d.permissions ?? r.permissions,
  };
}

/** The drafts with one role or group id replaced by the one the hub gave it. */
export function adoptId<T>(drafts: Record<string, T>, from: string, to: string): Record<string, T> {
  if (!(from in drafts)) return drafts;
  const { [from]: draft, ...rest } = drafts;
  return { ...rest, [to]: draft };
}

/** The role drafts with every use of a group replaced; null takes the roles out of it. */
export function regroup(drafts: Record<string, RoleDraft>, from: string, to: string | null): Record<string, RoleDraft> {
  return Object.fromEntries(Object.entries(drafts).map(([id, d]) => [id, d.category_id === from ? { ...d, category_id: to } : d]));
}

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);

/** The draft reduced to fields that actually differ from the saved role. */
export function effectiveDraft(role: RoleInfo, draft: RoleDraft | undefined): RoleDraft {
  const out: RoleDraft = {};
  if (!draft) return out;
  if (draft.name !== undefined && draft.name.trim() !== role.name) out.name = draft.name.trim();
  if (draft.color !== undefined && !same(draft.color, role.color)) out.color = draft.color;
  if (draft.icon !== undefined && !same(draft.icon, role.icon)) out.icon = draft.icon;
  if (draft.category_id !== undefined && !same(draft.category_id, role.category_id)) out.category_id = draft.category_id;
  if (draft.display_separately !== undefined && draft.display_separately !== !!role.display_separately) {
    out.display_separately = draft.display_separately;
  }
  if (draft.mentionable !== undefined && draft.mentionable !== !!role.mentionable) out.mentionable = draft.mentionable;
  if (draft.talk_power !== undefined && draft.talk_power !== (role.talk_power ?? 0)) out.talk_power = draft.talk_power;
  if (draft.permissions && changedPermissions(role.permissions, draft.permissions) > 0) out.permissions = draft.permissions;
  return out;
}

export function changedPermissions(saved: string[], next: string[]): number {
  return saved.filter((p) => !next.includes(p)).length + next.filter((p) => !saved.includes(p)).length;
}

/** What the bar counts: one per changed field, one per toggled permission. */
export function draftChangeCount(role: RoleInfo, draft: RoleDraft | undefined): number {
  const eff = effectiveDraft(role, draft);
  const { permissions, ...rest } = eff;
  return Object.keys(rest).length + (permissions ? changedPermissions(role.permissions, permissions) : 0);
}
