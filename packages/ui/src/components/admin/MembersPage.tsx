import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import type { Alliance, AllianceRole, CertIssuance, CertType, MemberAdminInfo, MuteInfo, RoleInfo, User } from "../../types";
import type { AllianceRoleActions } from "./allianceRoleActions";
import { askConfirm } from "../ConfirmDialog";
import { useDraftSection } from "../settings/SettingsDraft";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SmallMenu, type SmallMenuItem } from "../settings/SmallMenu";
import { MemberRow } from "./MemberRow";
import { MemberRolesPanel } from "./MemberRolesPanel";
import { MemberCertPanel } from "./MemberCertPanel";
import { joinedText, remainingText } from "./peopleFormat";

const PAGE = 50;

export type MemberAction = Promise<boolean | void>;

/** The acts on a person. Each is immediate, not part of the page's draft. They
 *  reject with the hub's message and resolve `false` when the user backed out. */
export interface MemberModeration {
  kick: (publicKey: string) => MemberAction;
  ban: (publicKey: string) => MemberAction;
  mute: (publicKey: string) => MemberAction;
  unmute: (publicKey: string) => MemberAction;
  timeout: (publicKey: string) => MemberAction;
  voiceMute: (publicKey: string) => MemberAction;
  voiceUnmute: (publicKey: string) => MemberAction;
}

export interface MemberCertificates {
  /** Each member's newest certificate that is not a badge. */
  latest: Map<string, CertIssuance>;
  types: CertType[];
  issue: (publicKey: string, certType?: string) => Promise<void>;
  /** Absent when the viewer may not revoke. */
  revoke?: (publicKey: string) => Promise<void>;
}

interface Props {
  members: MemberAdminInfo[];
  profiles: Map<string, User>;
  mutes: MuteInfo[];
  voiceMutedKeys: Set<string>;
  /** Public keys the hub matches to a search; absent, the list is filtered here. */
  onSearchMembers?: (query: string) => Promise<string[]>;
  /** Ban-list history marks by public key. */
  marks: Map<string, ReactNode>;
  listRoles: () => Promise<RoleInfo[]>;
  /** Present when the viewer may give roles; changes go through the draft. */
  roleEditing?: {
    myMaxPriority: number;
    assign: (publicKey: string, roleId: string) => Promise<void>;
    remove: (publicKey: string, roleId: string) => Promise<void>;
    onChanged: (publicKey: string, roles: RoleInfo[]) => void;
  };
  moderation: MemberModeration;
  /** Present when the viewer may issue certificates. */
  certificates?: MemberCertificates;
  /** On a hub with `alliance.roles`, with `roleEditing`: the alliance roles
   *  this hub gives its own members, in the same draft. */
  allianceRoles?: { listAlliances: () => Promise<Alliance[]>; actions: AllianceRoleActions };
}

interface AllianceGroup {
  id: string;
  name: string;
  roles: AllianceRole[];
}

const visibleRoles = (roles: RoleInfo[]) =>
  roles.filter((r) => r.id !== "builtin-everyone").sort((a, b) => b.priority - a.priority);

/** H-Membri: every person, their roles and what can be done to them, from the row. */
export function MembersPage({ members, profiles, mutes, voiceMutedKeys, onSearchMembers, marks, listRoles, roleEditing, moderation, certificates, allianceRoles }: Props) {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Set<string> | null>(null);
  const [roleFilter, setRoleFilter] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [allRoles, setAllRoles] = useState<RoleInfo[]>([]);
  const [open, setOpen] = useState<{ pk: string; panel: "roles" | "cert" } | null>(null);
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [groups, setGroups] = useState<AllianceGroup[]>([]);
  // Saved alliance roles by member, and the draft's, as role ids.
  const [aHeld, setAHeld] = useState<Record<string, string[]>>({});
  const [aDraft, setADraft] = useState<Record<string, string[]>>({});
  const allianceEditing = roleEditing ? allianceRoles : undefined;
  const searchRef = useRef(onSearchMembers);
  searchRef.current = onSearchMembers;

  useEffect(() => {
    listRoles().then(setAllRoles).catch(() => setAllRoles([]));
  }, [listRoles]);

  useEffect(() => {
    if (!allianceEditing) return;
    let stale = false;
    void (async () => {
      try {
        const alliances = await allianceEditing.listAlliances();
        // Only this hub's copy: the counts the partners would add are not
        // shown here, and a partner that is down would hold the page.
        const loaded = await Promise.all(alliances.map(async (a) => {
          const roles = (await allianceEditing.actions.list(a.id, { localOnly: true })).filter((r) => !r.builtin);
          const holders = await Promise.all(roles.map((r) => allianceEditing.actions.holders(a.id, r.id)));
          return { group: { id: a.id, name: a.name, roles }, holders: roles.map((r, i) => [r.id, holders[i]] as const) };
        }));
        const held: Record<string, string[]> = {};
        for (const { holders } of loaded) {
          for (const [roleId, list] of holders) {
            for (const h of list) held[h.public_key] = [...(held[h.public_key] ?? []), roleId];
          }
        }
        if (stale) return;
        setGroups(loaded.map((l) => l.group));
        setAHeld(held);
      } catch (e) {
        if (!stale) setNotice({ text: t("hub.admin.members.action_failed", { error: e instanceof Error ? e.message : String(e) }), error: true });
      }
    })();
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allianceEditing !== undefined]);

  const allianceOf = new Map(groups.flatMap((g) => g.roles.map((r) => [r.id, g] as const)));
  const aSaved = (pk: string) => aHeld[pk] ?? [];
  const aShown = (pk: string) => aDraft[pk] ?? aSaved(pk);
  const aDiff = (pk: string) => {
    const next = aDraft[pk];
    if (!next) return { add: [] as string[], remove: [] as string[] };
    const saved = aSaved(pk);
    return { add: next.filter((id) => !saved.includes(id)), remove: saved.filter((id) => !next.includes(id)) };
  };

  useEffect(() => {
    setLimit(PAGE);
    const q = query.trim();
    const search = searchRef.current;
    if (!q || !search) {
      setMatches(null);
      return;
    }
    let stale = false;
    const id = setTimeout(() => {
      search(q).then((keys) => { if (!stale) setMatches(new Set(keys)); }, () => { if (!stale) setMatches(null); });
    }, 300);
    return () => { stale = true; clearTimeout(id); };
  }, [query]);

  const byId = new Map(allRoles.map((r) => [r.id, r]));
  const savedIds = (m: MemberAdminInfo) => visibleRoles(m.roles).map((r) => r.id);
  const shownRoles = (m: MemberAdminInfo): RoleInfo[] => {
    const ids = draft[m.public_key];
    if (!ids) return visibleRoles(m.roles);
    return visibleRoles(ids.map((id) => byId.get(id) ?? m.roles.find((r) => r.id === id)).filter((r): r is RoleInfo => !!r));
  };
  const diff = (m: MemberAdminInfo) => {
    const next = draft[m.public_key];
    if (!next) return { add: [] as string[], remove: [] as string[] };
    const saved = savedIds(m);
    return { add: next.filter((id) => !saved.includes(id)), remove: saved.filter((id) => !next.includes(id)) };
  };
  const changes = members.reduce((n, m) => {
    const d = diff(m);
    const a = aDiff(m.public_key);
    return n + d.add.length + d.remove.length + a.add.length + a.remove.length;
  }, 0);

  useDraftSection(
    "members-roles",
    changes,
    async () => {
      if (!roleEditing) return;
      for (const m of members) {
        const a = aDiff(m.public_key);
        if (allianceEditing && a.add.length + a.remove.length > 0) {
          for (const id of a.add) await allianceEditing.actions.addHolder(allianceOf.get(id)!.id, id, m.public_key);
          for (const id of a.remove) await allianceEditing.actions.removeHolder(allianceOf.get(id)!.id, id, m.public_key);
          const next = aShown(m.public_key);
          setAHeld((h) => ({ ...h, [m.public_key]: next }));
          setADraft(({ [m.public_key]: _done, ...rest }) => rest);
        }
        const d = diff(m);
        if (d.add.length + d.remove.length === 0) continue;
        for (const id of d.add) await roleEditing.assign(m.public_key, id);
        for (const id of d.remove) await roleEditing.remove(m.public_key, id);
        roleEditing.onChanged(m.public_key, [
          ...m.roles.filter((r) => r.id === "builtin-everyone"),
          ...shownRoles(m),
        ]);
      }
      setDraft({});
      setADraft({});
    },
    () => {
      setDraft({});
      setADraft({});
    },
  );

  function toggleRole(m: MemberAdminInfo, roleId: string) {
    setDraft((d) => {
      const cur = d[m.public_key] ?? savedIds(m);
      const next = cur.includes(roleId) ? cur.filter((x) => x !== roleId) : [...cur, roleId];
      const saved = savedIds(m);
      const same = next.length === saved.length && next.every((x) => saved.includes(x));
      const { [m.public_key]: _drop, ...rest } = d;
      return same ? rest : { ...d, [m.public_key]: next };
    });
  }

  function toggleAllianceRole(m: MemberAdminInfo, roleId: string) {
    setADraft((d) => {
      const saved = aSaved(m.public_key);
      const cur = d[m.public_key] ?? saved;
      const next = cur.includes(roleId) ? cur.filter((x) => x !== roleId) : [...cur, roleId];
      const same = next.length === saved.length && next.every((x) => saved.includes(x));
      const { [m.public_key]: _drop, ...rest } = d;
      return same ? rest : { ...d, [m.public_key]: next };
    });
  }

  const nameOf = (m: MemberAdminInfo) => m.display_name || formatPubkey(m.public_key);

  async function act(m: MemberAdminInfo, run: () => MemberAction, doneKey: string) {
    setBusy(m.public_key);
    setNotice(null);
    try {
      if ((await run()) === false) return;
      setNotice({ text: t(doneKey, { name: nameOf(m) }), error: false });
    } catch (e) {
      setNotice({ text: t("hub.admin.members.action_failed", { error: e instanceof Error ? e.message : String(e) }), error: true });
    } finally {
      setBusy(null);
    }
  }

  const needle = query.trim().toLowerCase();
  const filtered = members.filter((m) => {
    if (roleFilter && !shownRoles(m).some((r) => r.id === roleFilter)) return false;
    if (!needle) return true;
    return matches
      ? matches.has(m.public_key)
      : (m.display_name ?? "").toLowerCase().includes(needle) || m.public_key.toLowerCase().includes(needle);
  });
  const nowSecs = Date.now() / 1000;
  const activeMutes = new Map(mutes.filter((x) => x.expires_at === null || x.expires_at > nowSecs).map((x) => [x.target_public_key, x]));
  const typeName = (id?: string | null) => (id ? certificates?.types.find((x) => x.id === id)?.name : undefined);

  function status(m: MemberAdminInfo): { text: string; warn: boolean } {
    const mute = activeMutes.get(m.public_key);
    if (mute) {
      return {
        text: mute.expires_at === null ? t("hub.admin.people.members.muted") : t("hub.admin.people.members.muted_for", { time: remainingText(t, mute.expires_at - nowSecs) }),
        warn: true,
      };
    }
    if (voiceMutedKeys.has(m.public_key)) return { text: t("hub.admin.people.members.voice_muted"), warn: true };
    const cert = certificates?.latest.get(m.public_key);
    const certType = cert?.standing === "good" ? typeName(cert.payload?.cert_type) : undefined;
    if (certType && nowSecs - m.first_seen_at >= 7 * 86400) return { text: t("hub.admin.people.members.certified", { type: certType }), warn: false };
    return { text: joinedText(t, m.first_seen_at, i18n.language, nowSecs), warn: false };
  }

  function menu(m: MemberAdminInfo): SmallMenuItem[] {
    const mute = activeMutes.get(m.public_key);
    const items: SmallMenuItem[] = mute
      ? [{ label: t("hub.admin.people.members.unmute"), onSelect: () => void act(m, () => moderation.unmute(m.public_key), "hub.admin.members.done.unmuted") }]
      : [
          { label: t("hub.admin.people.members.mute"), onSelect: () => void act(m, () => moderation.mute(m.public_key), "hub.admin.members.done.muted") },
          { label: t("hub.admin.people.members.timeout"), onSelect: () => void act(m, () => moderation.timeout(m.public_key), "hub.admin.members.done.timed_out") },
        ];
    items.push(voiceMutedKeys.has(m.public_key)
      ? { label: t("hub.admin.people.members.voice_unmute"), onSelect: () => void act(m, () => moderation.voiceUnmute(m.public_key), "hub.admin.members.done.voice_unmuted") }
      : { label: t("hub.admin.people.members.voice_mute"), onSelect: () => void act(m, () => moderation.voiceMute(m.public_key), "hub.admin.members.done.voice_muted") });
    if (certificates) {
      items.push({ label: t("hub.admin.people.members.issue_cert"), onSelect: () => setOpen({ pk: m.public_key, panel: "cert" }) });
      const cert = certificates.latest.get(m.public_key);
      const revoke = certificates.revoke;
      if (revoke && cert?.standing === "good") {
        items.push({
          label: t("hub.admin.people.members.revoke_cert"),
          onSelect: async () => {
            if (!(await askConfirm({ title: t("hub.admin.certs.revoke_confirm", { pubkey: nameOf(m) }), confirmLabel: t("hub.admin.certs.revoke"), danger: true }))) return;
            void act(m, async () => { await revoke(m.public_key); }, "hub.admin.members.done.cert_revoked");
          },
        });
      }
    }
    items.push(
      {
        label: t("hub.admin.people.members.kick"),
        danger: true,
        separated: true,
        onSelect: async () => {
          if (!(await askConfirm({ title: t("message.ctx.kick_confirm", { name: nameOf(m) }), confirmLabel: t("hub.admin.members.kick"), danger: true }))) return;
          void act(m, () => moderation.kick(m.public_key), "hub.admin.members.done.kicked");
        },
      },
      { label: t("hub.admin.people.members.ban"), danger: true, onSelect: () => void act(m, () => moderation.ban(m.public_key), "hub.admin.members.done.banned") },
    );
    return items;
  }

  const filterRoles = visibleRoles(allRoles).filter((r) => r.id !== "builtin-owner");
  const filterLabel = roleFilter ? byId.get(roleFilter)?.name ?? t("hub.admin.people.members.all_roles") : t("hub.admin.people.members.all_roles");
  const more = filtered.length - limit;

  return (
    <section>
      <h1>{t("settings.menu.hub.members")}</h1>
      <p className="st-lead">{t("hub.admin.people.members.lead", { count: members.length })}</p>

      <div className="vs-group">
        <div className="pp-toolbar">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("hub.admin.people.members.search")}
            aria-label={t("hub.admin.people.members.search")}
          />
          <SmallMenu
            label={filterLabel}
            items={[
              { label: t("hub.admin.people.members.all_roles"), onSelect: () => setRoleFilter(null) },
              ...filterRoles.map((r) => ({ label: r.name, onSelect: () => setRoleFilter(r.id) })),
            ]}
          />
        </div>
        {notice && <p role="status" className={notice.error ? "error-text" : "muted"}>{notice.text}</p>}
        {filtered.length > 0 && (
          <SettingsCard>
            {filtered.slice(0, limit).map((m) => {
              const s = status(m);
              const isOpen = open?.pk === m.public_key ? open.panel : null;
              return (
                <MemberRow
                  key={m.public_key}
                  member={m}
                  profile={profiles.get(m.public_key)}
                  roles={shownRoles(m)}
                  status={s.text}
                  warn={s.warn}
                  mark={marks.get(m.public_key)}
                  rolesOpen={isOpen === "roles"}
                  onRoles={roleEditing ? () => setOpen(isOpen === "roles" ? null : { pk: m.public_key, panel: "roles" }) : undefined}
                  menu={menu(m)}
                  busy={busy === m.public_key}
                  allianceRoles={aShown(m.public_key).flatMap((id) => {
                    const g = allianceOf.get(id);
                    const r = g?.roles.find((x) => x.id === id);
                    return g && r ? [{ id, name: r.name, colour: r.colour, alliance: g.name }] : [];
                  })}
                  panel={
                    isOpen === "roles" && roleEditing ? (
                      <MemberRolesPanel
                        roles={allRoles}
                        held={shownRoles(m).map((r) => r.id)}
                        myMaxPriority={roleEditing.myMaxPriority}
                        onToggle={(id) => toggleRole(m, id)}
                        alliances={allianceEditing ? { groups, held: aShown(m.public_key), onToggle: (id) => toggleAllianceRole(m, id) } : undefined}
                      />
                    ) : isOpen === "cert" && certificates ? (
                      <MemberCertPanel
                        types={certificates.types}
                        busy={busy === m.public_key}
                        onIssue={(type) => void act(m, async () => { await certificates.issue(m.public_key, type); setOpen(null); }, "hub.admin.members.done.cert_issued")}
                        onClose={() => setOpen(null)}
                      />
                    ) : undefined
                  }
                />
              );
            })}
          </SettingsCard>
        )}
        {members.length === 0 && <p className="muted">{t("hub.admin.members.empty")}</p>}
        {members.length > 0 && filtered.length === 0 && <p className="muted">{t("hub.admin.members.no_match")}</p>}
        {more > 0 && (
          <button type="button" className="pp-more" onClick={() => setLimit((n) => n + PAGE)}>
            {t("hub.admin.people.members.more", { count: Math.min(PAGE, more) })}
          </button>
        )}
      </div>
    </section>
  );
}
