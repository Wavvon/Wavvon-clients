import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { buildChannelTree, flattenTree, formatDate, type Channel } from "@wavvon/core";
import { ErrorRetry } from "../ErrorRetry";
import type { Alliance, AllianceDetail, AllianceManager, RoleInfo, SharedChannel } from "../../types";
import { useConfirm } from "../ConfirmDialog";
import { ChannelIcon } from "../Icons";
import { SettingsListRow } from "../settings/SettingsListRow";
import { useSettingsSubpage } from "../settings/SettingsSubpage";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { joinList } from "../../utils/messageDisclosure";
import type { AllianceManagerRoles, AlliancesSectionActions } from "./AlliancesSection";
import { AllyChannelsBlock, type AllyChannelGroup } from "./AllyChannelsBlock";
import { AllianceRolesBlock, type AllianceRolesDraft } from "./AllianceRolesBlock";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

/** The two settings of one alliance are a draft, held by the list page so a
 *  back link does not drop them. */
export interface AllianceDraft {
  people: boolean | undefined;
  setPeople: (v: boolean) => void;
  /** Role ids that manage the alliance here, as the draft has them. */
  managers: string[] | undefined;
  setManagers: (ids: string[]) => void;
  /** What the hub said, once it has: the page reports it so the draft has a base. */
  onLoaded: (people: boolean | null, managers: AllianceManager[] | null) => void;
  roles: AllianceRolesDraft;
}

interface Props {
  alliance: Alliance;
  activeHubUrl: string;
  hubName: string;
  channels: Channel[];
  actions: AlliancesSectionActions;
  managerRoles?: AllianceManagerRoles;
  canManageHubAlliances: boolean;
  draft: AllianceDraft;
  onBack: () => void;
  onLeft: () => void;
}

const TILE_COLORS = ["#4f7cff", "#3f9d6b", "#9b5de5", "#e0703b", "#d6457a", "#2aa7b8"];

/** "Tavola Rotonda" → "TR", "Orbita 7" → "O7", "Gabbiani" → "GA". */
export function hubInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function tileColor(key: string): string {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TILE_COLORS[h % TILE_COLORS.length];
}

function errorMessage(e: unknown): string {
  return errorText(e);
}

/** H-Alleanza. Sharing, unsharing, inviting and leaving happen at once; the
 *  people switch, who manages the alliance and the alliance roles' names and
 *  colours are a draft. */
export function AlliancePage({ alliance, activeHubUrl, hubName, channels, actions, managerRoles, canManageHubAlliances, draft, onBack, onLeft }: Props) {
  const { t, i18n } = useTranslation();
  const { confirm, dialog } = useConfirm();
  useSettingsSubpage({ title: alliance.name, onBack });

  const [detail, setDetail] = useState<AllianceDetail | null>(null);
  const [ownKey, setOwnKey] = useState<string | null>(null);
  const [shared, setShared] = useState<SharedChannel[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [managers, setManagers] = useState<AllianceManager[] | null>(null);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [editingManagers, setEditingManagers] = useState(false);
  const [adding, setAdding] = useState(false);
  const [toShare, setToShare] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pushUrl, setPushUrl] = useState("");
  const [pushMessage, setPushMessage] = useState("");
  const [pushSent, setPushSent] = useState(false);

  async function loadShared() {
    setShared(await actions.listAllianceSharedChannels(alliance.id));
  }

  async function load() {
    setLoadError(null);
    try {
      const [d, key, list] = await Promise.all([
        actions.getAlliance(alliance.id),
        actions.ownHubKey().catch(() => null),
        actions.listAllianceSharedChannels(alliance.id),
      ]);
      setDetail(d);
      setOwnKey(key);
      setShared(list);
      // A 403 means we cannot see the list; that is the same as no list here.
      const m = actions.listAllianceManagers ? await actions.listAllianceManagers(alliance.id).catch(() => null) : null;
      setManagers(m);
      draft.onLoaded(actions.setAlliancePeopleVisible ? !!d.people_visible : null, m);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  useEffect(() => {
    void load();
    if (managerRoles?.canManageRoles) managerRoles.listRoles().then(setRoles).catch(() => setRoles([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alliance.id]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const tree = useMemo(() => flattenTree(buildChannelTree(channels)), [channels]);
  const byId = useMemo(() => new Map(channels.map((c) => [c.id, c])), [channels]);

  const members = useMemo(() => {
    if (!detail) return [];
    const isOwn = (pk: string, url: string) => (ownKey ? pk === ownKey : url === "self");
    const own = detail.members.filter((m) => isOwn(m.hub_public_key, m.hub_url));
    const others = detail.members
      .filter((m) => !isOwn(m.hub_public_key, m.hub_url))
      .sort((a, b) => a.joined_at - b.joined_at);
    return [...own.map((m) => ({ ...m, own: true, hub_name: hubName || m.hub_name })), ...others.map((m) => ({ ...m, own: false }))];
  }, [detail, ownKey, hubName]);
  const partnerNames = members.filter((m) => !m.own).map((m) => m.hub_name);

  // Ours: the hub only lets us take back what we shared. A category shares
  // what it holds, so its children are not rows of their own here.
  const ourKey = ownKey ?? detail?.members.find((m) => m.hub_url === "self")?.hub_public_key ?? null;
  const ours = (shared ?? []).filter((s) => (ourKey ? s.hub_public_key === ourKey : byId.has(s.channel_id)) && s.parent_id === null);
  const sharedIds = new Set((shared ?? []).filter((s) => !ourKey || s.hub_public_key === ourKey).map((s) => s.channel_id));
  const shareable = tree.filter(({ node }) => !sharedIds.has(node.id));
  const picked = shareable.find(({ node }) => node.id === toShare)?.node;

  const allyGroups: AllyChannelGroup[] = members.filter((m) => !m.own).flatMap((m) => {
    const channels = (shared ?? []).filter((s) => s.hub_public_key === m.hub_public_key);
    if (channels.length === 0) return [];
    return [{
      key: m.hub_public_key,
      name: m.hub_name,
      tile: <span className="st-tile lk-hub-tile" style={{ background: tileColor(m.hub_public_key) }} aria-hidden="true">{hubInitials(m.hub_name)}</span>,
      channels,
    }];
  });

  const typeLabel = (s: SharedChannel) => {
    const local = byId.get(s.channel_id);
    if (s.is_category || local?.is_category) return t("hub.admin.links.channel_type.category");
    const type = local?.channel_type ?? s.channel_type ?? "text";
    return t(`hub.admin.links.channel_type.${type}`);
  };
  const categoryOf = (s: SharedChannel) => {
    const parentId = byId.get(s.channel_id)?.parent_id;
    const parent = parentId ? byId.get(parentId) : undefined;
    return parent?.is_category ? parent.name : null;
  };

  async function createCode() {
    if (!actions.createAllianceInvite) return;
    await run(async () => {
      const inv = await actions.createAllianceInvite!(alliance.id);
      setCode(btoa(JSON.stringify({ u: activeHubUrl, a: inv.alliance_id, t: inv.token })));
      setCopied(false);
      setPushSent(false);
    });
  }

  async function sendPush() {
    if (!actions.sendAlliancePushInvite || !pushUrl.trim()) return;
    await run(async () => {
      await actions.sendAlliancePushInvite!(alliance.id, pushUrl.trim(), activeHubUrl, pushMessage.trim() || null);
      setPushUrl("");
      setPushMessage("");
      setPushSent(true);
    });
  }

  async function share() {
    if (!toShare) return;
    await run(async () => {
      await actions.shareChannelWithAlliance(alliance.id, toShare, !!picked?.is_category);
      setToShare("");
      setAdding(false);
      await loadShared();
    });
  }

  async function leave() {
    const ok = await confirm({
      title: t("alliances.detail.leave_confirm", { name: alliance.name }),
      body: t("hub.admin.links.alliance.leave_desc"),
      confirmLabel: t("alliances.detail.leave"),
      danger: true,
    });
    if (!ok) return;
    await run(async () => {
      await actions.leaveAlliance(alliance.id);
      onLeft();
    });
  }

  const day = (at: number) => formatDate(at, { day: "numeric", month: "long" });
  const savedManagerIds = managers?.map((m) => m.role_id) ?? [];
  const managerIds = draft.managers ?? savedManagerIds;
  const roleName = (id: string) => roles.find((r) => r.id === id)?.name ?? managers?.find((m) => m.role_id === id)?.role_name ?? id;
  const canEditManagers = !!(managerRoles?.canManageRoles && actions.grantAllianceManager && actions.revokeAllianceManager);
  const delegable = roles.filter((r) => r.priority < (managerRoles?.myMaxPriority ?? 0) || managerIds.includes(r.id));
  const people = draft.people;

  if (!detail || shared === null) {
    return (
      <section>
        <h1>{alliance.name}</h1>
        {loadError ? <ErrorRetry message={loadError} onRetry={load} /> : <p className="muted">{t("alliances.loading")}</p>}
      </section>
    );
  }

  return (
    <section>
      {dialog}
      <h1>{alliance.name}</h1>
      <p className="st-lead">
        {partnerNames.length > 0
          ? t("hub.admin.links.alliance.lead", { hubs: joinList(partnerNames, i18n.language) })
          : t("hub.admin.links.alliance.lead_alone")}
      </p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.links.alliance.hubs")}</h2>
        <SettingsCard>
          {members.map((m) => (
            <SettingsListRow
              key={m.hub_public_key}
              lead={(
                <span className="st-tile lk-hub-tile" style={m.own ? undefined : { background: tileColor(m.hub_public_key) }} data-own={m.own || undefined} aria-hidden="true">
                  {hubInitials(m.hub_name)}
                </span>
              )}
              title={m.hub_name}
              description={m.own ? t("hub.admin.links.alliance.you") : t("hub.admin.links.alliance.since", { date: day(m.joined_at) })}
            />
          ))}
          {actions.createAllianceInvite && (
            <SettingsListRow
              title={t("hub.admin.links.alliance.invite")}
              description={t("hub.admin.links.alliance.invite_desc")}
              extra={code ? (
                <>
                  <span className="vs-row-desc">{t("hub.admin.links.alliance.code_hint")}</span>
                  <div className="lk-code-row">
                    <code className="pubkey-display lk-code">{code}</code>
                    <button
                      type="button"
                      className="btn-small"
                      onClick={() => { navigator.clipboard?.writeText(code).catch(() => {}); setCopied(true); }}
                    >
                      {copied ? t("hub.admin.links.copied") : t("alliances.invite.code.copy")}
                    </button>
                  </div>
                  {actions.sendAlliancePushInvite && (
                    <>
                      <span className="vs-row-desc">{t("hub.admin.links.alliance.push_hint")}</span>
                      <div className="lk-code-row">
                        <input
                          type="text"
                          value={pushUrl}
                          onChange={(e) => { setPushUrl(e.target.value); setPushSent(false); }}
                          placeholder={t("hub.admin.links.hub_address")}
                          aria-label={t("hub.admin.links.hub_address")}
                        />
                        <input
                          type="text"
                          value={pushMessage}
                          onChange={(e) => setPushMessage(e.target.value)}
                          placeholder={t("hub.admin.links.alliance.push_message")}
                          aria-label={t("hub.admin.links.alliance.push_message")}
                        />
                        <button type="button" className="btn-small" disabled={busy || !pushUrl.trim()} onClick={() => void sendPush()}>
                          {t("hub.admin.links.send")}
                        </button>
                      </div>
                      {pushSent && <span className="vs-row-desc">{t("hub.admin.links.alliance.push_sent")}</span>}
                    </>
                  )}
                </>
              ) : undefined}
            >
              <button type="button" className="btn-small" disabled={busy} onClick={() => void createCode()}>
                {t("hub.admin.links.alliance.create_code")}
              </button>
            </SettingsListRow>
          )}
        </SettingsCard>
      </div>

      {actions.roles && (
        <AllianceRolesBlock
          allianceId={alliance.id}
          actions={actions.roles}
          shared={ours.map((s) => ({ id: s.channel_id, name: s.channel_name }))}
          draft={draft.roles}
        />
      )}

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.links.alliance.channels", { count: ours.length })}</h2>
        <SettingsCard>
          {ours.length === 0 && <p className="muted md-empty">{t("alliances.share.empty")}</p>}
          {ours.map((s) => {
            const local = byId.get(s.channel_id);
            const category = categoryOf(s);
            return (
              <SettingsListRow
                key={s.channel_id}
                lead={(
                  <span className="lk-channel-icon" aria-hidden="true">
                    {s.is_category ? "▾" : <ChannelIcon icon={local?.icon ?? null} customIconSvg={local?.custom_icon_svg ?? null} channelType={local?.channel_type ?? s.channel_type} size={14} />}
                  </span>
                )}
                title={s.channel_name}
                description={category
                  ? t("hub.admin.links.alliance.channel_in", { type: typeLabel(s), category })
                  : typeLabel(s)}
              >
                <button
                  type="button"
                  className="btn-small"
                  disabled={busy}
                  onClick={() => void run(async () => { await actions.unshareChannelFromAlliance(alliance.id, s.channel_id); await loadShared(); })}
                >
                  {t("hub.admin.links.remove")}
                </button>
              </SettingsListRow>
            );
          })}
          <div className="ct-add-row">
            {adding ? (
              <div className="lk-code-row">
                <select value={toShare} onChange={(e) => setToShare(e.target.value)} aria-label={t("hub.admin.links.alliance.add_channel")}>
                  <option value="">{t("hub.admin.links.alliance.pick_channel")}</option>
                  {shareable.map(({ node, depth }) => (
                    <option key={node.id} value={node.id}>
                      {"  ".repeat(depth)}{node.is_category ? `${node.name} ${t("hub.admin.links.alliance.category_marker")}` : `${node.channel_type === "voice" ? "🔈" : "#"} ${node.name}`}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn-small" onClick={() => { setAdding(false); setToShare(""); }}>{t("hub.admin.links.cancel")}</button>
                <button type="button" className="btn-small primary" disabled={busy || !toShare} onClick={() => void share()}>{t("hub.admin.links.alliance.share")}</button>
              </div>
            ) : (
              <button type="button" className="btn-small" onClick={() => setAdding(true)}>{t("hub.admin.links.alliance.add_channel")}</button>
            )}
          </div>
        </SettingsCard>
        <p className="lk-note">{t("hub.admin.links.alliance.channels_note")}</p>
      </div>

      <AllyChannelsBlock groups={allyGroups} typeLabel={typeLabel} />

      {(people !== undefined || managers !== null) && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.links.alliance.settings")}</h2>
          <SettingsCard>
            {people !== undefined && (
              <SettingsListRow title={t("hub.admin.links.alliance.people")}>
                <Switch label={t("hub.admin.links.alliance.people")} checked={people} onChange={draft.setPeople} />
              </SettingsListRow>
            )}
            {managers !== null && (
              <SettingsListRow
                title={t("hub.admin.links.alliance.managers")}
                description={managerIds.length > 0 ? managerIds.map(roleName).join(", ") : t("alliances.managers.empty")}
                extra={editingManagers ? (
                  <div className="lk-checks">
                    {delegable.length === 0 && <span className="vs-row-desc">{t("hub.admin.links.alliance.no_roles")}</span>}
                    {delegable.map((r) => (
                      <label key={r.id} className="lk-check">
                        <input
                          type="checkbox"
                          checked={managerIds.includes(r.id)}
                          onChange={(e) => draft.setManagers(e.target.checked ? [...managerIds, r.id] : managerIds.filter((id) => id !== r.id))}
                        />
                        <span>{r.name}</span>
                      </label>
                    ))}
                  </div>
                ) : undefined}
              >
                {canEditManagers && (
                  <button type="button" className="btn-small" aria-expanded={editingManagers} onClick={() => setEditingManagers((v) => !v)}>
                    {t("hub.admin.links.alliance.change")}
                  </button>
                )}
              </SettingsListRow>
            )}
          </SettingsCard>
        </div>
      )}

      {canManageHubAlliances && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.links.alliance.leave_title")}</h2>
          <SettingsCard>
            <SettingsListRow
              title={t("hub.admin.links.alliance.leave", { name: alliance.name })}
              description={t("hub.admin.links.alliance.leave_desc")}
            >
              <button type="button" className="btn-small danger" disabled={busy} onClick={() => void leave()}>
                {t("alliances.detail.leave")}
              </button>
            </SettingsListRow>
          </SettingsCard>
        </div>
      )}
      {error && <p className="vs-error" role="alert">{hubErrorText(error)}</p>}
    </section>
  );
}
