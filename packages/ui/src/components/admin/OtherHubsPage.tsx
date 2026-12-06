import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDate } from "@wavvon/core";
import type { HubBadge, HubSelfTagSettings, PendingBadgeOffer } from "../../types";
import { useConfirm } from "../ConfirmDialog";
import { useDraftSection } from "../settings/SettingsDraft";
import { SettingsListRow } from "../settings/SettingsListRow";
import { SettingsCard, SettingsCardRow } from "../settings/voice/SettingsCard";

/** The hub's discovery tags (edited on the hub card) and the badges between hubs. */
export interface ServerTagsSectionActions {
  getDiscoveryTags: () => Promise<HubSelfTagSettings>;
  setDiscoveryTags: (tags: string[], nsfw: boolean) => Promise<void>;
  listBadges: () => Promise<HubBadge[]>;
  listPendingBadges: () => Promise<PendingBadgeOffer[]>;
  acceptBadge: (id: string) => Promise<void>;
  declineBadge: (id: string) => Promise<void>;
  removeBadge: (id: string) => Promise<void>;
  grantBadge: (targetHubUrl: string, label: string) => Promise<void>;
}

export interface CrestPolicy {
  policy: "all" | "allies" | "none";
  blocklist: string[];
}

export interface CrestPolicyActions {
  get: () => Promise<CrestPolicy>;
  save: (policy: CrestPolicy) => Promise<void>;
}

const POLICIES: CrestPolicy["policy"][] = ["all", "allies", "none"];

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The blocklist holds hub URLs; the field shows them without "https://"
 *  and gives a bare address that scheme back. */
export function blocklistToField(list: string[]): string {
  return list.map((u) => u.replace(/^https:\/\//, "")).join(", ");
}

export function fieldToBlocklist(field: string): string[] {
  return field
    .split(/[\s,]+/)
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean)
    .map((s) => (/^https?:\/\//.test(s) ? s : `https://${s}`));
}

interface Props {
  /** Present on a hub with `hub.crest`, for a viewer holding `hub.settings`. */
  crest?: CrestPolicyActions;
  badges: ServerTagsSectionActions;
}

/** H-AltriHub: which crests from other hubs show here (a draft), and the
 *  badges between hubs (accepted, declined, removed and sent at once). */
export function OtherHubsPage({ crest, badges: actions }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [saved, setSaved] = useState<CrestPolicy | null>(null);
  const [policy, setPolicy] = useState<CrestPolicy["policy"]>("all");
  const [blocked, setBlocked] = useState("");
  const [crestError, setCrestError] = useState<string | null>(null);
  const [badges, setBadges] = useState<HubBadge[] | null>(null);
  const [pending, setPending] = useState<PendingBadgeOffer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState("");
  const [label, setLabel] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!crest) return;
    crest.get().then((p) => {
      setSaved(p);
      setPolicy(p.policy);
      setBlocked(blocklistToField(p.blocklist));
    }).catch((e) => setCrestError(errorMessage(e)));
  }, [crest]);

  async function loadBadges() {
    try {
      const [b, p] = await Promise.all([actions.listBadges(), actions.listPendingBadges()]);
      setBadges(b);
      setPending(p);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  useEffect(() => { void loadBadges(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const blocklist = fieldToBlocklist(blocked);
  const policyChanged = !!saved && policy !== saved.policy;
  const blocklistChanged = !!saved && blocklist.join("\n") !== saved.blocklist.join("\n");
  useDraftSection(
    "crest-policy",
    (policyChanged ? 1 : 0) + (blocklistChanged ? 1 : 0),
    async () => {
      const next = { policy, blocklist };
      await crest!.save(next);
      setSaved(next);
      setBlocked(blocklistToField(next.blocklist));
    },
    () => {
      if (!saved) return;
      setPolicy(saved.policy);
      setBlocked(blocklistToField(saved.blocklist));
    },
  );

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await loadBadges();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(b: HubBadge) {
    const ok = await confirm({
      title: t("hub.admin.tags.remove_badge_confirm"),
      confirmLabel: t("hub.admin.links.remove"),
      danger: true,
    });
    if (ok) await run(() => actions.removeBadge(b.id));
  }

  async function send() {
    if (!target.trim() || !label.trim()) return;
    setSent(false);
    await run(async () => {
      await actions.grantBadge(target.trim(), label.trim());
      setTarget("");
      setLabel("");
      setSent(true);
    });
  }

  const day = (at: number) => formatDate(at, { day: "numeric", month: "long" });

  return (
    <section>
      {dialog}
      <h1>{t("settings.menu.hub.otherhubs")}</h1>
      <p className="st-lead">{t("hub.admin.links.other.lead")}</p>

      {crest && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.links.other.crests")}</h2>
          <SettingsCard>
            {saved === null ? (
              crestError ? <p className="vs-error" role="alert">{crestError}</p> : <p className="muted md-empty">{t("alliances.loading")}</p>
            ) : (
              <>
                <SettingsCardRow title={t("hub.admin.links.other.which")}>
                  <div className="vs-seg" role="radiogroup" aria-label={t("hub.admin.links.other.which")}>
                    {POLICIES.map((p) => (
                      <button
                        key={p}
                        type="button"
                        role="radio"
                        aria-checked={policy === p}
                        className={policy === p ? "active" : undefined}
                        onClick={() => setPolicy(p)}
                      >
                        {t(`hub.admin.links.other.policy.${p}`)}
                      </button>
                    ))}
                  </div>
                </SettingsCardRow>
                <SettingsCardRow title={t("hub.admin.links.other.blocked")} htmlFor="crest-blocklist">
                  <input
                    id="crest-blocklist"
                    type="text"
                    className="lk-field"
                    value={blocked}
                    onChange={(e) => setBlocked(e.target.value)}
                  />
                </SettingsCardRow>
              </>
            )}
          </SettingsCard>
        </div>
      )}

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.links.other.received")}</h2>
        <SettingsCard>
          {badges === null && !error && <p className="muted md-empty">{t("alliances.loading")}</p>}
          {badges !== null && badges.length === 0 && pending.length === 0 && (
            <p className="muted md-empty">{t("hub.admin.tags.badges.empty")}</p>
          )}
          {badges?.map((b) => (
            <SettingsListRow
              key={b.id}
              lead={<span className="lk-badge">{b.label}</span>}
              title={t("hub.admin.links.other.from", { hub: b.issuer_name?.trim() || hostOf(b.issuer_url) })}
              description={t("hub.admin.links.alliance.since", { date: day(b.accepted_at) })}
            >
              <button type="button" className="btn-small" disabled={busy} onClick={() => void remove(b)}>
                {t("hub.admin.links.remove")}
              </button>
            </SettingsListRow>
          ))}
          {pending.map((p) => (
            <SettingsListRow
              key={p.id}
              lead={<span className="lk-badge pending">{p.label}</span>}
              title={t("hub.admin.links.other.offered_by", { hub: p.from_hub_name?.trim() || hostOf(p.from_hub_url) })}
              description={t("hub.admin.links.other.waiting")}
            >
              <button type="button" className="btn-small" disabled={busy} onClick={() => void run(() => actions.declineBadge(p.id))}>
                {t("hub.admin.links.decline")}
              </button>
              <button type="button" className="btn-small primary" disabled={busy} onClick={() => void run(() => actions.acceptBadge(p.id))}>
                {t("hub.admin.links.accept")}
              </button>
            </SettingsListRow>
          ))}
        </SettingsCard>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.links.other.give")}</h2>
        <SettingsCard>
          <div className="st-field-row">
            <input
              type="text"
              value={target}
              onChange={(e) => { setTarget(e.target.value); setSent(false); }}
              placeholder={t("hub.admin.links.hub_address")}
              aria-label={t("hub.admin.links.hub_address")}
            />
            <input
              type="text"
              value={label}
              onChange={(e) => { setLabel(e.target.value); setSent(false); }}
              placeholder={t("hub.admin.links.other.badge_name")}
              aria-label={t("hub.admin.links.other.badge_name")}
            />
            <button type="button" className="btn-small" disabled={busy || !target.trim() || !label.trim()} onClick={() => void send()}>
              {t("hub.admin.links.send")}
            </button>
          </div>
        </SettingsCard>
        {sent && <p className="lk-note" role="status">{t("hub.admin.tags.grant.sent")}</p>}
      </div>
      {error && <p className="vs-error" role="alert">{error}</p>}
    </section>
  );
}
