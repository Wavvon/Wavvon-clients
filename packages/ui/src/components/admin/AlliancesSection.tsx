import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Channel } from "@wavvon/core";
import { ErrorRetry } from "../ErrorRetry";
import type { Alliance, AllianceDetail, AllianceInvite, AllianceManager, AllianceRole, PendingAllianceInvite, RoleInfo, SharedChannel } from "../../types";
import { SettingsListRow } from "../settings/SettingsListRow";
import { SmallMenu } from "../settings/SmallMenu";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { ChevronIcon } from "../Icons";
import { joinList } from "../../utils/messageDisclosure";
import { useDraftSection } from "../settings/SettingsDraft";
import { AlliancePage, type AllianceDraft } from "./AlliancePage";
import type { AllianceRoleEdit, NewAllianceRole } from "./AllianceRolesBlock";
import type { AllianceRoleActions } from "./allianceRoleActions";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

export interface AlliancesSectionActions {
  listAlliances: () => Promise<Alliance[]>;
  createAlliance: (name: string) => Promise<Alliance>;
  leaveAlliance: (allianceId: string) => Promise<void>;
  listPendingAllianceInvites: () => Promise<PendingAllianceInvite[]>;
  acceptAllianceInvite: (inviteId: string, ownHubUrl: string) => Promise<void>;
  declineAllianceInvite: (inviteId: string) => Promise<void>;
  listAllianceSharedChannels: (allianceId: string) => Promise<SharedChannel[]>;
  shareChannelWithAlliance: (allianceId: string, channelId: string, includeDescendants?: boolean) => Promise<void>;
  unshareChannelFromAlliance: (allianceId: string, channelId: string) => Promise<void>;
  /** `GET /alliances/{id}`: the member hubs with the day each joined, and the people switch. */
  getAlliance: (allianceId: string) => Promise<AllianceDetail>;
  /** This hub's own key, which tells it apart among the members. */
  ownHubKey: () => Promise<string>;
  /** The alliance-wide people switch; present only on a hub with
   *  `alliance.people`. The hub refuses it to anyone who cannot manage the alliance. */
  setAlliancePeopleVisible?: (allianceId: string, visible: boolean) => Promise<void>;
  /** Admin-initiated direct push to another hub's federation endpoint. */
  sendAlliancePushInvite?: (allianceId: string, targetHubUrl: string, ownHubUrl: string, message: string | null) => Promise<void>;
  /** Mints a signed invite token for this alliance — paired client-side with
   *  the hub's own URL into a pasteable share code (base64 JSON). */
  createAllianceInvite?: (allianceId: string) => Promise<AllianceInvite>;
  /** Joins an alliance from a pasted share code: the inviter's hub URL, the
   *  alliance id, and the signed token it encodes. */
  joinAllianceByCode?: (inviterHubUrl: string, allianceId: string, inviteToken: string, ownHubUrl: string) => Promise<void>;
  /** The roles delegated to manage one alliance. Resolves null on a hub
   *  without `alliance.permissions`, which hides the row. */
  listAllianceManagers?: (allianceId: string) => Promise<AllianceManager[] | null>;
  grantAllianceManager?: (allianceId: string, roleId: string) => Promise<void>;
  revokeAllianceManager?: (allianceId: string, roleId: string) => Promise<void>;
  /** Present on a hub advertising `alliance.roles`. */
  roles?: AllianceRoleActions;
}

/** What the managers row needs from the roles page: delegating is
 *  `roles.manage`, and only to a role below your own, as the hub enforces. */
export interface AllianceManagerRoles {
  listRoles: () => Promise<RoleInfo[]>;
  canManageRoles: boolean;
  myMaxPriority: number;
}

interface Props {
  activeHubUrl: string;
  /** This hub's name as the settings show it, for its own row. */
  hubName: string;
  channels: Channel[];
  actions: AlliancesSectionActions;
  managerRoles?: AllianceManagerRoles;
  /** `alliances.manage`: the hub-scoped acts (create, join, accept or
   *  decline an invite, leave). Without it the page still lists the alliances,
   *  for someone who edits their grant lists or manages one of them. */
  canManageHubAlliances: boolean;
}

function errorMessage(e: unknown): string {
  return errorText(e);
}

/** Leaf channels in a shared list: a category is a container, not a channel. */
export function sharedChannelCount(list: SharedChannel[]): number {
  return list.filter((s) => !s.is_category).length;
}

type Adding = null | "create" | "join";

/** H-Alleanze: invitations on top, then the alliances this hub is in; one
 *  alliance opens H-Alleanza. Every act on this page happens at once. */
export function AlliancesSection({ activeHubUrl, hubName, channels, actions, managerRoles, canManageHubAlliances }: Props) {
  const { t, i18n } = useTranslation();
  const [alliances, setAlliances] = useState<Alliance[] | null>(null);
  const [invites, setInvites] = useState<PendingAllianceInvite[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<Adding>(null);
  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [peopleSaved, setPeopleSaved] = useState<Record<string, boolean>>({});
  const [peopleDraft, setPeopleDraft] = useState<Record<string, boolean>>({});
  const [managersSaved, setManagersSaved] = useState<Record<string, string[]>>({});
  const [managersDraft, setManagersDraft] = useState<Record<string, string[]>>({});
  const [rolesSaved, setRolesSaved] = useState<Record<string, AllianceRole[]>>({});
  const [roleEdits, setRoleEdits] = useState<Record<string, Record<string, AllianceRoleEdit>>>({});
  const [rolesAdded, setRolesAdded] = useState<Record<string, NewAllianceRole[]>>({});
  const [rolesVersion, setRolesVersion] = useState(0);

  const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const peopleChanges = Object.entries(peopleDraft).filter(([id, v]) => peopleSaved[id] !== undefined && v !== peopleSaved[id]);
  const managerChanges = Object.entries(managersDraft).filter(([id, v]) => managersSaved[id] && !sameSet(v, managersSaved[id]));
  // Per alliance, each role's fields that really differ from the saved list.
  const roleChanges = Object.entries(roleEdits).flatMap(([aid, edits]) =>
    Object.entries(edits).flatMap(([rid, e]) => {
      const saved = rolesSaved[aid]?.find((r) => r.id === rid);
      if (!saved) return [];
      const patch: AllianceRoleEdit = {};
      if (e.name !== undefined && e.name.trim() !== saved.name) patch.name = e.name.trim();
      if (e.colour !== undefined && (e.colour ?? null) !== (saved.colour ?? null)) patch.colour = e.colour;
      return Object.keys(patch).length ? [{ aid, rid, patch }] : [];
    }),
  );
  const roleChangeCount = roleChanges.reduce((n, c) => n + Object.keys(c.patch).length, 0)
    + Object.values(rolesAdded).reduce((n, l) => n + l.length, 0);
  const resetRoles = () => {
    setRoleEdits({});
    setRolesAdded({});
  };
  useDraftSection(
    "alliances",
    peopleChanges.length + managerChanges.length + roleChangeCount,
    async () => {
      if (actions.roles) {
        for (const list of Object.values(rolesAdded)) {
          if (list.some((n) => !n.name.trim())) throw new Error(t("hub.admin.links.alliance.roles.name_required"));
        }
        for (const { aid, rid, patch } of roleChanges) {
          await actions.roles.update(aid, rid, patch);
          setRoleEdits(({ [aid]: edits, ...rest }) => {
            const { [rid]: _done, ...left } = edits ?? {};
            return { ...rest, [aid]: left };
          });
        }
        for (const [aid, list] of Object.entries(rolesAdded)) {
          for (const n of list) {
            await actions.roles.create(aid, { name: n.name.trim(), colour: n.colour });
            setRolesAdded((d) => ({ ...d, [aid]: (d[aid] ?? []).filter((x) => x.key !== n.key) }));
          }
        }
        resetRoles();
        setRolesVersion((v) => v + 1);
      }
      for (const [id, v] of peopleChanges) {
        await actions.setAlliancePeopleVisible!(id, v);
        setPeopleSaved((s) => ({ ...s, [id]: v }));
      }
      for (const [id, next] of managerChanges) {
        const before = managersSaved[id];
        for (const role of next.filter((r) => !before.includes(r))) await actions.grantAllianceManager!(id, role);
        for (const role of before.filter((r) => !next.includes(r))) await actions.revokeAllianceManager!(id, role);
        setManagersSaved((s) => ({ ...s, [id]: next }));
      }
      setPeopleDraft({});
      setManagersDraft({});
    },
    () => {
      setPeopleDraft({});
      setManagersDraft({});
      resetRoles();
    },
  );

  const draftFor = (id: string): AllianceDraft => ({
    people: peopleDraft[id] ?? peopleSaved[id],
    setPeople: (v) => setPeopleDraft((d) => ({ ...d, [id]: v })),
    managers: managersDraft[id] ?? managersSaved[id],
    setManagers: (ids) => setManagersDraft((d) => ({ ...d, [id]: ids })),
    onLoaded: (people, managers) => {
      if (people !== null) setPeopleSaved((s) => ({ ...s, [id]: people }));
      if (managers) setManagersSaved((s) => ({ ...s, [id]: managers.map((m) => m.role_id) }));
    },
    roles: {
      edits: roleEdits[id] ?? {},
      setEdit: (roleId, edit) =>
        setRoleEdits((d) => {
          const { [roleId]: _old, ...rest } = d[id] ?? {};
          return { ...d, [id]: edit ? { ...rest, [roleId]: edit } : rest };
        }),
      added: rolesAdded[id] ?? [],
      setAdded: (list) => setRolesAdded((d) => ({ ...d, [id]: list })),
      version: rolesVersion,
      onLoaded: (list) => setRolesSaved((s) => ({ ...s, [id]: list })),
    },
  });

  async function load() {
    setError(null);
    try {
      const [a, i] = await Promise.all([
        actions.listAlliances(),
        // The hub refuses the invite list without alliances.manage, and that
        // refusal must not blank the alliances this caller may still see.
        canManageHubAlliances ? actions.listPendingAllianceInvites() : Promise.resolve([]),
      ]);
      setAlliances(a);
      setInvites(i);
      const entries = await Promise.all(a.map(async (al) => {
        try {
          return [al.id, sharedChannelCount(await actions.listAllianceSharedChannels(al.id))] as const;
        } catch {
          return null;
        }
      }));
      setCounts(Object.fromEntries(entries.filter((e) => e !== null)));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function handleCreate() {
    const n = name.trim();
    if (!n) return;
    void run(async () => {
      const created = await actions.createAlliance(n);
      setName("");
      setAdding(null);
      setOpen(created.id);
    });
  }

  function handleJoin() {
    if (!actions.joinAllianceByCode) return;
    const code = joinCode.trim();
    if (!code) return;
    let inviterUrl: string, allianceId: string, inviteToken: string;
    try {
      const parsed = JSON.parse(atob(code)) as { u?: string; a?: string; t?: string };
      if (!parsed.u || !parsed.a || !parsed.t) throw new Error("invalid");
      inviterUrl = parsed.u; allianceId = parsed.a; inviteToken = parsed.t;
    } catch {
      setError(t("alliances.join.invalid_code"));
      return;
    }
    void run(async () => {
      await actions.joinAllianceByCode!(inviterUrl, allianceId, inviteToken, activeHubUrl);
      setJoinCode("");
      setAdding(null);
    });
  }

  const openAlliance = open ? alliances?.find((a) => a.id === open) : undefined;
  if (openAlliance) {
    return (
      <AlliancePage
        alliance={openAlliance}
        activeHubUrl={activeHubUrl}
        hubName={hubName}
        channels={channels}
        actions={actions}
        managerRoles={managerRoles}
        canManageHubAlliances={canManageHubAlliances}
        draft={draftFor(openAlliance.id)}
        onBack={() => { setOpen(null); void load(); }}
        onLeft={() => { setOpen(null); void load(); }}
      />
    );
  }

  const channelsLabel = (n: number | null | undefined) =>
    n === null || n === undefined ? null : t("hub.admin.links.alliances.channels", { count: n });
  const withHubs = (names: string[] | null | undefined) =>
    names && names.length > 0 ? t("hub.admin.links.alliances.with", { hubs: joinList(names, i18n.language) }) : null;
  const line = (...parts: (string | null)[]) => parts.filter(Boolean).join(" · ");
  const total = (alliances?.length ?? 0) + invites.length;
  const menuItems = [
    { label: t("hub.admin.links.alliances.create"), description: t("hub.admin.links.alliances.create_desc"), onSelect: () => setAdding("create") },
    ...(actions.joinAllianceByCode
      ? [{ label: t("hub.admin.links.alliances.join"), description: t("hub.admin.links.alliances.join_desc"), onSelect: () => setAdding("join") }]
      : []),
  ];

  return (
    <section>
      <h1>{t("settings.menu.hub.alliances")}</h1>
      <p className="st-lead">{t("hub.admin.links.alliances.lead")}</p>
      <div className="vs-group">
        <div className="pp-group-head lk-group-head">
          <h2 className="vs-group-title">{t("hub.admin.links.alliances.yours", { count: total })}</h2>
          {canManageHubAlliances && (
            <SmallMenu label={t("hub.admin.links.alliances.add")} items={menuItems} primary wide />
          )}
        </div>
        {adding === "create" && (
          <SettingsCard className="lk-add-card">
            <div className="st-field-row">
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleCreate(); }}
                placeholder={t("hub.admin.links.alliances.name_placeholder")}
                aria-label={t("hub.admin.links.alliances.name_placeholder")}
              />
              <button type="button" className="btn-small" onClick={() => { setAdding(null); setName(""); }}>{t("hub.admin.links.cancel")}</button>
              <button type="button" className="btn-small primary" disabled={busy || !name.trim()} onClick={handleCreate}>{t("hub.admin.links.alliances.create_button")}</button>
            </div>
          </SettingsCard>
        )}
        {adding === "join" && (
          <SettingsCard className="lk-add-card">
            <div className="st-field-row">
              <input
                type="text"
                autoFocus
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleJoin(); }}
                placeholder={t("alliances.join.placeholder")}
                aria-label={t("hub.admin.links.alliances.join")}
              />
              <button type="button" className="btn-small" onClick={() => { setAdding(null); setJoinCode(""); }}>{t("hub.admin.links.cancel")}</button>
              <button type="button" className="btn-small primary" disabled={busy || !joinCode.trim()} onClick={handleJoin}>{t("alliances.join.button")}</button>
            </div>
          </SettingsCard>
        )}
        <SettingsCard>
          {alliances === null ? (
            error ? <ErrorRetry message={error} onRetry={load} /> : <p className="muted md-empty">{t("alliances.loading")}</p>
          ) : total === 0 ? (
            <p className="muted md-empty">{t("alliances.empty")}</p>
          ) : (
            <>
              {invites.map((inv) => (
                <SettingsListRow
                  key={inv.id}
                  className="lk-invite-row"
                  lead={<span className="st-tile lk-alliance-tile" aria-hidden="true">🤝</span>}
                  title={<>{inv.alliance_name} <span className="lk-tag">{t("hub.admin.links.alliances.invite_tag")}</span></>}
                  description={line(
                    t("hub.admin.links.alliances.invites_you", { hub: inv.from_hub_name }),
                    withHubs(inv.member_hub_names),
                    channelsLabel(inv.shared_channel_count),
                  )}
                >
                  <button type="button" className="btn-small" disabled={busy} onClick={() => void run(() => actions.declineAllianceInvite(inv.id))}>
                    {t("hub.admin.links.decline")}
                  </button>
                  <button type="button" className="btn-small primary" disabled={busy} onClick={() => void run(() => actions.acceptAllianceInvite(inv.id, activeHubUrl))}>
                    {t("hub.admin.links.accept")}
                  </button>
                </SettingsListRow>
              ))}
              {alliances.map((a) => (
                <button key={a.id} type="button" className="lk-row-button" onClick={() => setOpen(a.id)}>
                  <SettingsListRow
                    lead={<span className="st-tile lk-alliance-tile" aria-hidden="true">🤝</span>}
                    title={a.name}
                    description={line(withHubs(a.member_hub_names), channelsLabel(counts[a.id])) || undefined}
                  >
                    <ChevronIcon size={12} dir="right" />
                  </SettingsListRow>
                </button>
              ))}
            </>
          )}
        </SettingsCard>
        {error && alliances !== null && <p className="vs-error" role="alert">{hubErrorText(error)}</p>}
      </div>
      <p className="lk-note">{t("hub.admin.links.alliances.note")}</p>
    </section>
  );
}
