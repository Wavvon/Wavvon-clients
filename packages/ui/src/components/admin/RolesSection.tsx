import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MemberAdminInfo, RoleCategory, RoleInfo } from "../../types";
import type { PermissionCatalogueEntry } from "../../utils/channelPermissions";
import { ErrorRetry } from "../ErrorRetry";
import { askConfirm } from "../ConfirmDialog";
import { useDraftSection } from "../settings/SettingsDraft";
import { useSettingsSubpage } from "../settings/SettingsSubpage";
import { RoleList } from "./RoleList";
import { RolePage } from "./RolePage";
import { draftChangeCount, effectiveDraft, type RoleDraft } from "./roleDraft";
import { movableRoles } from "./RoleOrderEditor";
import { roleName } from "./peopleFormat";
import { errorText } from "../../utils/allianceSend";
import { hubErrorText } from "../../utils/hubErrorText";

/** Permission ids this build ships a label for.
 *
 * **Not the catalogue.** The hub owns that and serves it at `GET /permissions`
 * (capability `permissions.catalogue`), because four hand-maintained copies is
 * how six enforced permissions ended up missing from this screen and four that
 * gated nothing ended up on it.
 *
 * What stays here is the set this client can *name*. A hub newer than this
 * build can send an id with no label, and the screen shows the id rather than
 * hiding a permission that exists — being multi-hub, that is a normal state
 * and not an error.
 *
 * Nothing renders from this array. It exists so `templateLabels` can prove the
 * four catalogs name the same set.
 */
export const ALL_PERMISSIONS: string[] = [
  "messages.read",
  "messages.send",
  "messages.manage",
  "forum.posts.create",
  "forum.posts.manage",
  "channels.manage",
  "channels.appearance",
  "channels.permissions",
  "voice.join",
  "voice.screen_share",
  "voice.camera",
  "voice.soundboard.use",
  "voice.soundboard.manage",
  "voice.move_members",
  "voice.stage",
  "moderation.kick",
  "moderation.mute",
  "moderation.timeout",
  "moderation.ban.temporary",
  "moderation.ban.permanent",
  "moderation.reports.read",
  "moderation.reports.review",
  "moderation.settings",
  "banlist.read",
  "banlist.sources.manage",
  "banlist.overrides",
  "banlist.settings",
  "roles.manage",
  "members.read",
  "hub.settings",
  "hub.appearance",
  "hub.admission",
  "invites.manage",
  "events.create",
  "events.manage",
  "certs.issue",
  "certs.revoke",
  "certs.settings",
  "badges.manage",
  "emojis.manage",
  "alliances.manage",
  "directory.publish",
  "webhooks.incoming.manage",
  "webhooks.outgoing.manage",
  "apps.register",
  "audit.read",
  "surveys.manage",
  "surveys.responses.read",
  "stickers.packs.manage",
  "stickers.external",
  "stickers.moderate",
];

/** What the editor for one role offers: the hub's catalogue, plus whatever
 *  that role already holds. The second half matters on a hub that serves no
 *  catalogue — without it the editor is empty and an existing grant cannot
 *  even be taken away. Order is the catalogue's, extras last. */
export function roleEditorIds(catalogueIds: string[], rolePermissions: string[]): string[] {
  return [...catalogueIds, ...rolePermissions.filter((p) => !catalogueIds.includes(p))];
}

export interface RoleUpdateInput {
  name?: string;
  permissions?: string[];
  priority?: number;
  display_separately?: boolean;
  color?: string | null;
  icon?: string | null;
  category_id?: string | null;
  mentionable?: boolean;
  /** 0 to 1,000,000; a hub with `roles.talkpower`. */
  talk_power?: number;
}

export interface RoleCategoryUpdate {
  name?: string;
  color?: string | null;
  icon?: string | null;
  position?: number;
}

export interface RoleCategoryManagerActions {
  createRoleCategory: (input: { name: string; position: number }) => Promise<RoleCategory>;
  updateRoleCategory: (id: string, updates: RoleCategoryUpdate) => Promise<RoleCategory>;
  deleteRoleCategory: (id: string) => Promise<void>;
}

export interface RolesSectionActions extends Partial<RoleCategoryManagerActions> {
  listRoles: () => Promise<RoleInfo[]>;
  createRole: (input: {
    name: string;
    permissions: string[];
    priority: number;
    display_separately: boolean;
    talk_power?: number;
  }) => Promise<RoleInfo>;
  updateRole: (roleId: string, updates: RoleUpdateInput) => Promise<RoleInfo>;
  deleteRole: (roleId: string) => Promise<void>;
  listRoleCategories?: () => Promise<RoleCategory[]>;
  /** The hub's own permission catalogue, which is what this screen offers.
   *  Absent, or rejected, means the hub serves none — it is on the older
   *  snake_case ids, which share no spelling with the ones this build knows,
   *  so there is nothing to offer rather than switches the hub would refuse. */
  listPermissionCatalogue?: () => Promise<PermissionCatalogueEntry[]>;
  /** `PUT /roles/order`, highest first; present only on a hub advertising
   *  `roles.order`. Returns every role in its new place. */
  reorderRoles?: (roleIdsHighestFirst: string[]) => Promise<RoleInfo[]>;
  /** The hub orders `everyone` like any other role (`roles.order.everyone`). */
  everyoneMovable?: boolean;
  /** The hub gives roles a talk power (`roles.talkpower`). */
  talkPower?: boolean;
  /** A role's members. Both absent means the members of a role are not shown. */
  assignRoleToUser?: (pubkey: string, roleId: string) => Promise<void>;
  removeRoleFromUser?: (pubkey: string, roleId: string) => Promise<void>;
}

interface Props {
  actions: RolesSectionActions;
  /** The caller's highest role priority: roles at or above it cannot move. */
  myMaxPriority?: number;
  /** The hub members with their roles: member counts and a role's members. */
  members?: MemberAdminInfo[];
  onMemberRolesChanged?: (publicKey: string, roles: RoleInfo[]) => void;
  /** The hub has `emojis.manage`: offer that permission. */
  emojisPermission?: boolean;
  /** A role to open at once, e.g. a program's own role from Programmi. */
  initialOpenId?: string | null;
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** H-Ruoli and, one level down, H-Ruolo. Every edit on either is part of the
 *  page's draft; creating and deleting a role or a group are immediate. */
export function RolesSection({ actions, myMaxPriority, members, onMemberRolesChanged, emojisPermission, initialOpenId }: Props) {
  const { t } = useTranslation();
  const [roles, setRoles] = useState<RoleInfo[] | null>(null);
  const [categories, setCategories] = useState<RoleCategory[]>([]);
  const [catalogue, setCatalogue] = useState<PermissionCatalogueEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(initialOpenId ?? null);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, RoleDraft>>({});
  const [holderDrafts, setHolderDrafts] = useState<Record<string, string[]>>({});
  const [order, setOrder] = useState<string[] | null>(null);
  const [catDrafts, setCatDrafts] = useState<Record<string, RoleCategoryUpdate>>({});

  const supportsCategories = !!(
    actions.listRoleCategories && actions.createRoleCategory && actions.updateRoleCategory && actions.deleteRoleCategory
  );

  async function load() {
    setError(null);
    try {
      const [r, c] = await Promise.all([
        actions.listRoles(),
        actions.listRoleCategories ? actions.listRoleCategories() : Promise.resolve([]),
      ]);
      setRoles(r);
      setCategories(c);
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Its own effect: a hub that cannot serve a catalogue must leave the roles
  // readable rather than turning the screen into an error.
  useEffect(() => {
    let cancelled = false;
    const pending = actions.listPermissionCatalogue?.();
    if (!pending) return;
    pending
      .then((entries) => { if (!cancelled) setCatalogue(entries); })
      .catch(() => { /* hub too old to serve one: nothing to offer is the honest answer */ });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const holdersOf = (roleId: string) => (members ?? []).filter((m) => m.roles.some((r) => r.id === roleId)).map((m) => m.public_key);
  const savedOrder = roles && myMaxPriority !== undefined ? movableRoles(roles, myMaxPriority, !!actions.everyoneMovable).map((r) => r.id) : [];
  const orderChanged = !!order && order.join() !== savedOrder.join();
  const catChanges = Object.entries(catDrafts).reduce((n, [id, d]) => {
    const c = categories.find((x) => x.id === id);
    if (!c) return n;
    return n + (Object.keys(d) as (keyof RoleCategoryUpdate)[]).filter((k) => (d[k] ?? null) !== (c[k] ?? null)).length;
  }, 0);
  const holderChanges = Object.entries(holderDrafts).reduce((n, [roleId, next]) => {
    const saved = holdersOf(roleId);
    return n + next.filter((p) => !saved.includes(p)).length + saved.filter((p) => !next.includes(p)).length;
  }, 0);
  const roleChanges = (roles ?? []).reduce((n, r) => n + draftChangeCount(r, roleDrafts[r.id]), 0);

  function resetDrafts() {
    setRoleDrafts({});
    setHolderDrafts({});
    setOrder(null);
    setCatDrafts({});
  }

  useDraftSection(
    "roles",
    roleChanges + holderChanges + catChanges + (orderChanged ? 1 : 0),
    async () => {
      if (!roles) return;
      for (const [id, d] of Object.entries(catDrafts)) {
        const c = categories.find((x) => x.id === id);
        if (!c) continue;
        const patch: RoleCategoryUpdate = {};
        for (const k of Object.keys(d) as (keyof RoleCategoryUpdate)[]) {
          if ((d[k] ?? null) !== (c[k] ?? null)) (patch as Record<string, unknown>)[k] = d[k];
        }
        if (Object.keys(patch).length) await actions.updateRoleCategory!(id, patch);
      }
      if (orderChanged && order) await actions.reorderRoles!(order);
      for (const r of roles) {
        const eff = effectiveDraft(r, roleDrafts[r.id]);
        if (Object.keys(eff).length) await actions.updateRole(r.id, eff);
      }
      const roleById = new Map(roles.map((r) => [r.id, r]));
      for (const [roleId, next] of Object.entries(holderDrafts)) {
        const saved = holdersOf(roleId);
        const role = roleById.get(roleId);
        if (!role) continue;
        for (const pk of next.filter((p) => !saved.includes(p))) {
          await actions.assignRoleToUser!(pk, roleId);
          const m = members?.find((x) => x.public_key === pk);
          if (m) onMemberRolesChanged?.(pk, [...m.roles, role]);
        }
        for (const pk of saved.filter((p) => !next.includes(p))) {
          await actions.removeRoleFromUser!(pk, roleId);
          const m = members?.find((x) => x.public_key === pk);
          if (m) onMemberRolesChanged?.(pk, m.roles.filter((x) => x.id !== roleId));
        }
      }
      resetDrafts();
      await load();
    },
    resetDrafts,
  );

  const open = roles?.find((r) => r.id === openId) ?? null;
  useSettingsSubpage(open ? { title: roleName({ id: open.id, name: roleDrafts[open.id]?.name ?? open.name }), onBack: () => setOpenId(null) } : null);

  async function guarded(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (roles === null) {
    if (error) {
      return (
        <section>
          <h1>{t("settings.menu.hub.roles")}</h1>
          <ErrorRetry message={error} onRetry={load} />
        </section>
      );
    }
    return <p className="muted">{t("hub.admin.roles.loading")}</p>;
  }

  const effectiveCategories = categories.map((c) => ({ ...c, ...catDrafts[c.id] }) as RoleCategory);
  const effectiveRoles = roles.map((r) => {
    const d = roleDrafts[r.id];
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
  });
  const offered = catalogue.map((e) => e.id).filter((id) => emojisPermission || id !== "emojis.manage");
  const canAssign = !!(members && actions.assignRoleToUser && actions.removeRoleFromUser);
  const holderCount = (roleId: string) => (holderDrafts[roleId] ?? holdersOf(roleId)).length;

  if (open) {
    const role = effectiveRoles.find((r) => r.id === open.id)!;
    const builtin = open.id.startsWith("builtin-");
    return (
      <section>
        <h1>{roleName(role)}</h1>
        {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
        <RolePage
          role={role}
          memberCount={open.id === "builtin-everyone" ? null : holderCount(open.id)}
          showAppearance={!builtin}
          talkPower={!!actions.talkPower}
          categories={supportsCategories ? effectiveCategories : undefined}
          onDraft={(patch) => setRoleDrafts((d) => ({ ...d, [open.id]: { ...d[open.id], ...patch } }))}
          permissionIds={roleEditorIds(offered, open.permissions.filter((p) => emojisPermission || p !== "emojis.manage"))}
          catalogue={catalogue}
          membersPanel={
            canAssign && open.id !== "builtin-everyone"
              ? {
                  members: members!,
                  holders: holderDrafts[open.id] ?? holdersOf(open.id),
                  canEdit: myMaxPriority !== undefined && open.priority < myMaxPriority,
                  onChange: (next) =>
                    setHolderDrafts((d) => {
                      const { [open.id]: _drop, ...rest } = d;
                      return sameSet(next, holdersOf(open.id)) ? rest : { ...d, [open.id]: next };
                    }),
                }
              : undefined
          }
          onDelete={
            builtin
              ? undefined
              : async () => {
                  if (!(await askConfirm({ title: t("hub.admin.roles.delete_confirm", { name: open.name }), confirmLabel: t("hub.admin.roles.delete"), danger: true }))) return;
                  await guarded(async () => {
                    await actions.deleteRole(open.id);
                    setRoleDrafts(({ [open.id]: _gone, ...rest }) => rest);
                    setHolderDrafts(({ [open.id]: _gone, ...rest }) => rest);
                    setOpenId(null);
                    await load();
                  });
                }
          }
        />
      </section>
    );
  }

  return (
    <section>
      <h1>{t("settings.menu.hub.roles")}</h1>
      <p className="st-lead">{t("hub.admin.people.roles.lead")}</p>
      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
      <RoleList
        roles={effectiveRoles}
        categories={effectiveCategories}
        order={order}
        memberCount={(r) => (r.id === "builtin-everyone" ? null : holderCount(r.id))}
        allPermissions={offered}
        onOpen={setOpenId}
        onNew={() =>
          void guarded(async () => {
            const created = await actions.createRole({ name: t("hub.admin.roles.new_default"), permissions: [], priority: 1, display_separately: false });
            await load();
            setOpenId(created.id);
          })
        }
        reorder={
          actions.reorderRoles && myMaxPriority !== undefined
            ? { myMaxPriority, everyoneMovable: !!actions.everyoneMovable, onReorder: (ids) => setOrder(ids) }
            : undefined
        }
        groups={
          supportsCategories
            ? {
                onEdit: (id, patch) => setCatDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } })),
                onCreate: (name) =>
                  guarded(async () => {
                    const position = categories.length ? Math.max(...categories.map((c) => c.position)) + 1 : 0;
                    await actions.createRoleCategory!({ name, position });
                    await load();
                  }),
                onDelete: async (c) => {
                  const count = roles.filter((r) => r.category_id === c.id).length;
                  if (!(await askConfirm({ title: t("hub.admin.roles.cat.delete_confirm_n", { name: c.name, count }), confirmLabel: t("hub.admin.people.roles.delete_group"), danger: true }))) return;
                  await guarded(async () => {
                    await actions.deleteRoleCategory!(c.id);
                    setCatDrafts(({ [c.id]: _gone, ...rest }) => rest);
                    await load();
                  });
                },
              }
            : undefined
        }
      />
    </section>
  );
}
