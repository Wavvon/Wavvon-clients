import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { HubBadge, HubSelfTagSettings, PendingBadgeOffer } from "../../types";
import { useConfirm } from "../ConfirmDialog";
import { SettingRow } from "../SettingRow";
import { useDraftSection } from "../settings/SettingsDraft";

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

interface Props {
  actions: ServerTagsSectionActions;
  /** Self-tags are edited on the hub card; only the NSFW flag stays here. */
  tagsOnCard?: boolean;
}

export function ServerTagsSection({ actions, tagsOnCard }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [open, setOpen] = useState<string | null>(null);
  const row = (id: string) => ({
    open: open === id,
    onToggle: () => setOpen((cur) => (cur === id ? null : id)),
  });
  const [tagsInput, setTagsInput] = useState("");
  const [nsfw, setNsfw] = useState(false);
  const [savedTags, setSavedTags] = useState({ tags: "", nsfw: false });
  const [error, setError] = useState<string | null>(null);

  const [badges, setBadges] = useState<HubBadge[]>([]);
  const [pendingBadges, setPendingBadges] = useState<PendingBadgeOffer[]>([]);
  const [loadingBadges, setLoadingBadges] = useState(false);

  const [grantTargetUrl, setGrantTargetUrl] = useState("");
  const [grantLabel, setGrantLabel] = useState("");
  const [grantStatus, setGrantStatus] = useState<"idle" | "sending" | "ok" | string>("idle");

  useEffect(() => {
    void loadTags();
    void loadBadgeData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadTags() {
    try {
      const s = await actions.getDiscoveryTags();
      setTagsInput(s.self_tags.join(", "));
      setNsfw(s.nsfw);
      setSavedTags({ tags: s.self_tags.join(", "), nsfw: s.nsfw });
    } catch { /* first load — ignore */ }
  }

  async function loadBadgeData() {
    setLoadingBadges(true);
    try {
      const [b, p] = await Promise.all([actions.listBadges(), actions.listPendingBadges()]);
      setBadges(b);
      setPendingBadges(p);
    } catch { /* ignore */ } finally {
      setLoadingBadges(false);
    }
  }

  useDraftSection(
    "server-tags",
    (!tagsOnCard && tagsInput !== savedTags.tags) || nsfw !== savedTags.nsfw,
    async () => {
      // With the tags on the card, keep whatever the card last saved.
      const tags = tagsOnCard
        ? (await actions.getDiscoveryTags()).self_tags
        : tagsInput.split(",").map((t) => t.trim()).filter(Boolean);
      await actions.setDiscoveryTags(tags, nsfw);
      setSavedTags({ tags: tagsInput, nsfw });
    },
    () => {
      setTagsInput(savedTags.tags);
      setNsfw(savedTags.nsfw);
    },
  );

  async function handleAccept(id: string) {
    try { await actions.acceptBadge(id); await loadBadgeData(); } catch { /* ignore */ }
  }

  async function handleDecline(id: string) {
    try { await actions.declineBadge(id); await loadBadgeData(); } catch { /* ignore */ }
  }

  async function handleRemoveBadge(id: string) {
    const ok = await confirm({
      title: t("hub.admin.tags.remove_badge_confirm"),
      confirmLabel: t("hub.admin.tags.remove_badge"),
      danger: true,
    });
    if (!ok) return;
    // The old body swallowed every failure, so a refused removal looked
    // exactly like a successful one.
    try {
      await actions.removeBadge(id);
      await loadBadgeData();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleGrantBadge() {
    if (!grantTargetUrl.trim() || !grantLabel.trim()) return;
    setGrantStatus("sending");
    try {
      await actions.grantBadge(grantTargetUrl.trim(), grantLabel.trim());
      setGrantStatus("ok");
      setGrantTargetUrl("");
      setGrantLabel("");
      setTimeout(() => setGrantStatus("idle"), 2000);
    } catch (e) {
      setGrantStatus(String(e));
    }
  }

  return (
    <section>
      {dialog}
      <h1>{t("hub.admin.tags.title")}</h1>
      {error && <p className="error-text">{error}</p>}

      <SettingRow
        title={t("hub.admin.tags.self.label")}
        state={tagsInput.trim() || t("settings.row.none")}
        {...row("self")}
      >
        {tagsOnCard ? (
          <p className="muted">{t("hub.admin.tags.self.on_card")}</p>
        ) : (
          <>
            <p className="muted">{t("hub.admin.tags.self.hint")}</p>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder={t("hub.admin.tags.self.placeholder")}
              style={{ width: "100%" }}
            />
          </>
        )}
        <label className="checkbox-label" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={nsfw} onChange={(e) => setNsfw(e.target.checked)} />
          {t("hub.admin.tags.nsfw")}
        </label>
      </SettingRow>

      <SettingRow
        title={t("hub.admin.tags.badges.label")}
        state={badges.length === 0
          ? t("hub.admin.tags.badges.empty")
          : t("hub.admin.tags.state.badges", { count: badges.length })}
        meta={badges.length > 0 ? String(badges.length) : undefined}
        attention={pendingBadges.length > 0}
        {...row("badges")}
      >
        <p className="muted">{t("hub.admin.tags.badges.hint")}</p>
        {loadingBadges && <p className="muted">{t("hub.admin.tags.badges.loading")}</p>}
        {badges.length === 0 && !loadingBadges && (
          <p className="muted">{t("hub.admin.tags.badges.empty")}</p>
        )}
        {badges.map((b) => (
          <div key={b.id} className="settings-row">
            <div>
              <span className="discover-badge-attestation">🏅 {b.label}</span>
              <span className="muted" style={{ marginLeft: 8, fontSize: "var(--text-sm)" }}>
                {t("hub.admin.tags.from", { url: b.issuer_url })}
              </span>
            </div>
            <button className="btn-secondary danger" onClick={() => handleRemoveBadge(b.id)}>{t("hub.admin.tags.badges.remove")}</button>
          </div>
        ))}
      </SettingRow>

      {pendingBadges.length > 0 && (
        <div className="settings-section">
          <label className="settings-label">{t("hub.admin.tags.offers.label")}</label>
          {pendingBadges.map((p) => (
            <div key={p.id} className="settings-row">
              <div>
                <span>🏅 {p.label}</span>
                <span className="muted" style={{ marginLeft: 8, fontSize: "var(--text-sm)" }}>
                  {t("hub.admin.tags.from", { url: p.from_hub_url })}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn-primary" onClick={() => handleAccept(p.id)}>{t("hub.admin.tags.offers.accept")}</button>
                <button className="btn-secondary" onClick={() => handleDecline(p.id)}>{t("hub.admin.tags.offers.decline")}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <SettingRow
        title={t("hub.admin.tags.grant.label")}
        state={t("hub.admin.tags.state.grant")}
        {...row("grant")}
      >
        <p className="muted">{t("hub.admin.tags.grant.hint")}</p>
        <div className="settings-row" style={{ flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
          <input
            type="text"
            placeholder={t("hub.admin.tags.grant.target_placeholder")}
            value={grantTargetUrl}
            onChange={(e) => setGrantTargetUrl(e.target.value)}
            style={{ width: "100%" }}
          />
          <input
            type="text"
            placeholder={t("hub.admin.tags.grant.label_placeholder")}
            value={grantLabel}
            onChange={(e) => setGrantLabel(e.target.value)}
            style={{ width: "100%" }}
          />
        </div>
        {grantStatus === "ok" && <p className="muted">{t("hub.admin.tags.grant.sent")}</p>}
        {grantStatus !== "idle" && grantStatus !== "sending" && grantStatus !== "ok" && (
          <p className="error-text">{grantStatus}</p>
        )}
        <button
          className="btn-primary"
          onClick={handleGrantBadge}
          disabled={!grantTargetUrl.trim() || !grantLabel.trim() || grantStatus === "sending"}
        >
          {grantStatus === "sending" ? t("hub.admin.tags.grant.sending") : t("hub.admin.tags.grant.submit")}
        </button>
      </SettingRow>
    </section>
  );
}
