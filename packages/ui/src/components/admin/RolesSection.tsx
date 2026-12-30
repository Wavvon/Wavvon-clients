import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MemberAdminInfo, RoleCategory, RoleInfo } from "../../types";
import type { PermissionCatalogueEntry } from "../../utils/channelPermissions";
import { ErrorRetry } from "../ErrorRetry";
import { askConfirm } from "../ConfirmDialog";
import { useDraftSection } from "../settings/SettingsDraft";
import { useSettingsSubpage } from "../settings/SettingsSubpage";
import { RoleList } from "./RoleList";
import { RolePage, type RoleTab } from "./RolePage";
import { NEW_ROLE_ID, adoptId, blankRole, draftChangeCount, effectiveDraft, regroup, withDraft, type RoleDraft } from "./roleDraft";
import { movableRoles } from "./RoleOrderEditor";
import { roleName } from "./peopleFormat";
import { errorText } from "../../utils/hubErrorText";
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
  /** Whether the viewer holds a permission: nobody can give one they lack. */
  canGrant?: (permission: string) => boolean;
  /** A role to open at once, e.g. a program's own role from Programmi. */
  initialOpenId?: string | null;
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** H-Ruoli and, one level down, H-Ruolo. Every edit on either is part of the
 *  page's draft, a new role and a group made on its page included. Deleting a
 *  role or a group, and "+ New role group" under the list, are immediate. */
export function RolesSection({ actions, myMaxPriority, members, onMemberRolesChanged, emojisPermission, canGrant, initialOpenId }: Props) {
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
  const [tab, setTab] = useState<RoleTab>("permissions");
  // Groups named on a role's page, made on the hub when the page is saved.
  const [newGroups, setNewGroups] = useState<RoleCategory[]>([]);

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
  const blank = blankRole(roles);
  const newRoleTouched = draftChangeCount(blank, roleDrafts[NEW_ROLE_ID]) + (holderDrafts[NEW_ROLE_ID]?.length ?? 0) > 0;

  function resetDrafts() {
    setRoleDrafts({});
    setHolderDrafts({});
    setOrder(null);
    setCatDrafts({});
    setNewGroups([]);
  }

  useDraftSection(
    "roles",
    roleChanges + holderChanges + catChanges + newGroups.length + (orderChanged ? 1 : 0) + draftChangeCount(blank, roleDrafts[NEW_ROLE_ID]),
    async () => {
      if (!roles) return;
      const nameless = (newRoleTouched && !roleDrafts[NEW_ROLE_ID]?.name?.trim()) || roles.some((r) => roleDrafts[r.id]?.name?.trim() === "");
      if (nameless) throw new Error(t("hub.admin.people.role.name_required"));
      let drafts = roleDrafts;
      let holders = holderDrafts;
      let saved = roles;
      // Each thing made here takes its hub id in the draft at once: a save that
      // fails later and is tried again must not make it twice.
      for (const g of newGroups) {
        const made = await actions.createRoleCategory!({ name: g.name, position: g.position });
        drafts = regroup(drafts, g.id, made.id);
        setRoleDrafts(drafts);
        setNewGroups((list) => list.filter((x) => x.id !== g.id));
        setCategories((list) => [...list, made]);
      }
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
      if (newRoleTouched) {
        const wanted = withDraft(blank, drafts[NEW_ROLE_ID]);
        const made = await actions.createRole({
          name: wanted.name.trim(),
          permissions: wanted.permissions,
          priority: blank.priority,
          display_separately: !!wanted.display_separately,
          ...(wanted.talk_power ? { talk_power: wanted.talk_power } : {}),
        });
        drafts = adoptId(drafts, NEW_ROLE_ID, made.id);
        holders = adoptId(holders, NEW_ROLE_ID, made.id);
        saved = [...saved, made];
        setRoleDrafts(drafts);
        setHolderDrafts(holders);
        setRoles(saved);
        setOpenId((id) => (id === NEW_ROLE_ID ? made.id : id));
      }
      for (const r of saved) {
        const eff = effectiveDraft(r, drafts[r.id]);
        if (Object.keys(eff).length) await actions.updateRole(r.id, eff);
      }
      const roleById = new Map(saved.map((r) => [r.id, r]));
      for (const [roleId, next] of Object.entries(holders)) {
        const had = holdersOf(roleId);
        const role = roleById.get(roleId);
        if (!role) continue;
        for (const pk of next.filter((p) => !had.includes(p))) {
          await actions.assignRoleToUser!(pk, roleId);
          const m = members?.find((x) => x.public_key === pk);
          if (m) onMemberRolesChanged?.(pk, [...m.roles, role]);
        }
        for (const pk of had.filter((p) => !next.includes(p))) {
          await actions.removeRoleFromUser!(pk, roleId);
          const m = members?.find((x) => x.public_key === pk);
          if (m) onMemberRolesChanged?.(pk, m.roles.filter((x) => x.id !== roleId));
        }
      }
      resetDrafts();
      await load();
    },
    resetDrafts,
    undefined,
    undefined,
    roleDrafts,
  );

  const open = openId === NEW_ROLE_ID ? blank : roles?.find((r) => r.id === openId) ?? null;
  const openName = open ? roleName({ id: open.id, name: roleDrafts[open.id]?.name ?? open.name }).trim() || t("hub.admin.roles.new_default") : "";
  useSettingsSubpage(open ? { title: openName, onBack: () => setOpenId(null) } : null);

  function openRole(id: string, on: RoleTab = "permissions") {
    setTab(on);
    setOpenId(id);
  }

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

  const effectiveCategories = [...categories.map((c) => ({ ...c, ...catDrafts[c.id] }) as RoleCategory), ...newGroups];
  const nextPosition = effectiveCategories.length ? Math.max(...effectiveCategories.map((c) => c.position)) + 1 : 0;
  const draftRole = (id: string, patch: RoleDraft) => setRoleDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
  const effectiveRoles = roles.map((r) => withDraft(r, roleDrafts[r.id]));
  // A new role left half written stays in the list, to be found again.
  if (newRoleTouched) effectiveRoles.push(withDraft(blank, roleDrafts[NEW_ROLE_ID]));

  /** A group made on this role's page, not saved yet and used by no other role, goes when the role leaves it. */
  function dropGroupOf(roleId: string) {
    const group = effectiveRoles.find((r) => r.id === roleId)?.category_id;
    if (!effectiveRoles.some((r) => r.id !== roleId && r.category_id === group)) setNewGroups((list) => list.filter((g) => g.id !== group));
  }
  const offered = catalogue.map((e) => e.id).filter((id) => emojisPermission || id !== "emojis.manage");
  const canAssign = !!(members && actions.assignRoleToUser && actions.removeRoleFromUser);
  const holderCount = (roleId: string) => (holderDrafts[roleId] ?? holdersOf(roleId)).length;

  if (open) {
    const role = withDraft(open, roleDrafts[open.id]);
    const builtin = open.id.startsWith("builtin-");
    return (
      <section>
        <h1>{openName}</h1>
        {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
        <RolePage
          role={role}
          tab={tab}
          onTab={setTab}
          isNew={open.id === NEW_ROLE_ID}
          onNewGroup={
            supportsCategories
              ? (name) => {
                  const id = `new-group-${crypto.randomUUID()}`;
                  dropGroupOf(open.id);
                  setNewGroups((list) => [...list, { id, name, position: nextPosition, color: null, icon: null, created_at: 0 }]);
                  draftRole(open.id, { category_id: id });
                }
              : undefined
          }
          memberCount={open.id === "builtin-everyone" ? null : holderCount(open.id)}
          showAppearance={!builtin}
          talkPower={!!actions.talkPower}
          categories={supportsCategories ? effectiveCategories : undefined}
          onDraft={(patch) => {
            if (patch.category_id !== undefined && patch.category_id !== role.category_id) dropGroupOf(open.id);
            draftRole(open.id, patch);
          }}
          permissionIds={roleEditorIds(offered, open.permissions.filter((p) => emojisPermission || p !== "emojis.manage"))}
          catalogue={catalogue}
          canGrant={canGrant}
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
                  if (open.id === NEW_ROLE_ID) {
                    dropGroupOf(NEW_ROLE_ID);
                    setRoleDrafts(({ [NEW_ROLE_ID]: _gone, ...rest }) => rest);
                    setHolderDrafts(({ [NEW_ROLE_ID]: _gone, ...rest }) => rest);
                    setOpenId(null);
                    return;
                  }
                  if (!(await askConfirm({ title: t("hub.admin.roles.delete_confirm", { name: open.name }), confirmLabel: t("hub.admin.roles.delete"), danger: true }))) return;
                  await guarded(async () => {
                    await actions.deleteRole(open.id);
                    dropGroupOf(open.id);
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
        onOpen={(id) => openRole(id, id === NEW_ROLE_ID ? "appearance" : "permissions")}
        onOpenMembers={canAssign ? (id) => openRole(id, "members") : undefined}
        onNew={() => openRole(NEW_ROLE_ID, "appearance")}
        reorder={
          actions.reorderRoles && myMaxPriority !== undefined
            ? { myMaxPriority, everyoneMovable: !!actions.everyoneMovable, onReorder: (ids) => setOrder(ids) }
            : undefined
        }
        groups={
          supportsCategories
            ? {
                onMove: (roleId, categoryId) => draftRole(roleId, { category_id: categoryId }),
                onEdit: (id, patch) => {
                  if (newGroups.some((g) => g.id === id)) setNewGroups((list) => list.map((g) => (g.id === id ? ({ ...g, ...patch } as RoleCategory) : g)));
                  else setCatDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
                },
                onCreate: (name) =>
                  guarded(async () => {
                    await actions.createRoleCategory!({ name, position: nextPosition });
                    await load();
                  }),
                onDelete: async (c) => {
                  if (newGroups.some((g) => g.id === c.id)) {
                    setNewGroups((list) => list.filter((g) => g.id !== c.id));
                    setRoleDrafts((d) => regroup(d, c.id, null));
                    return;
                  }
                  const count = effectiveRoles.filter((r) => r.category_id === c.id).length;
                  if (!(await askConfirm({ title: t("hub.admin.roles.cat.delete_confirm_n", { name: c.name, count }), confirmLabel: t("hub.admin.people.roles.delete_group"), danger: true }))) return;
                  await guarded(async () => {
                    await actions.deleteRoleCategory!(c.id);
                    setRoleDrafts((d) => regroup(d, c.id, null));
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
