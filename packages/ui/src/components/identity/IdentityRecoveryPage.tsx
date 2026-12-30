import { placeText } from "./guardianPlace";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDate, formatPubkey } from "@wavvon/core";
import type { GuardianKind, GuardianView, IdentityStatus } from "../../identityTypes";
import { GUARDIAN_KIND_KEY, GUARDIAN_KIND_TITLE_KEY, identityNeedsAttention, isCutOff, policyNamesOtherHubs, policyOnNoHub } from "../../identityTypes";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { recoveryDraft, setRecoveryDraft, type WizardStart } from "./recoveryDraft";
import { RecoverySetupWizard, type HubOption, type RecoverySetupActions } from "./RecoverySetupWizard";

interface Props {
  status: IdentityStatus | null;
  /** Hubs this identity has joined, offered as home hubs. */
  joined: HubOption[];
  actions: RecoverySetupActions;
}


function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** A yellow warning triangle: the tab and the page while the identity needs setting up. */
export function WarningTriangle({ label }: { label: string }) {
  return (
    <svg className="identity-triangle" role="img" aria-label={label} width="14" height="14" viewBox="0 0 16 16">
      <path d="M8 1.5 15 14H1z" fill="currentColor" />
      <path d="M8 6v4M8 11.6v.8" stroke="var(--bg)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Settings → Identity & recovery (identity-control-ux.md §2-§4): every device
 *  sees it; only the master edits. */
const HUBS_LATE_MS = 3000;

export function IdentityRecoveryPage({ status, joined, actions }: Props) {
  const { t } = useTranslation();
  const [opened, setWizard] = useState<WizardStart | null>(null);
  // One left unsigned goes on where it was.
  const [parked, setParked] = useState(() => status && recoveryDraft(status.identityId));
  const parkedFor = useRef(status?.identityId);
  if (parkedFor.current !== status?.identityId) {
    parkedFor.current = status?.identityId;
    setParked(status && recoveryDraft(status.identityId));
  }
  const wizard = opened ?? parked?.wizard ?? null;
  // The list is unreadable for a moment after a load, while the sessions come
  // back: that is loading, and only a list still unread after a while is a failure.
  const hubsUnread = status?.homeHubs === null;
  const [hubsLate, setHubsLate] = useState(false);
  useEffect(() => {
    setHubsLate(false);
    if (!hubsUnread) return;
    const timer = setTimeout(() => setHubsLate(true), HUBS_LATE_MS);
    return () => clearTimeout(timer);
  }, [hubsUnread]);

  // A hub going down while the wizard is open leaves the list unread again:
  // the wizard goes on with the one it had, and keeps what was typed.
  const [read, setRead] = useState<{ id: string; hubs: string[] } | null>(null);
  useEffect(() => {
    if (status?.homeHubs) setRead({ id: status.identityId, hubs: status.homeHubs });
  }, [status?.identityId, status?.homeHubs]);

  if (!status) {
    return (
      <section>
        <h1>{t("identity.page.title")}</h1>
        <p className="muted">{t("modal.loading")}</p>
      </section>
    );
  }

  const master = status.masterLabel ?? t("identity.master_unknown");
  const noHub = status.homeHubs !== null && status.homeHubs.length === 0;
  const policy = status.policy;
  const locked = status.recoveries.some((r) => r.locked);
  const cutOff = isCutOff(status);
  const editReason = !status.isMaster ? t("identity.page.managed_by", { master }) : locked ? t("identity.page.locked") : null;

  // The wizard starts from the home hubs: opened before they are read, it
  // would start from none, and saving would replace them.
  const wizardHubs = status.homeHubs ?? (read?.id === status.identityId ? read.hubs : null);
  if (wizard && status.isMaster && !wizardHubs) {
    return (
      <section>
        <h1>{t("identity.page.title")}</h1>
        <p className="muted">{t("modal.loading")}</p>
      </section>
    );
  }

  if (wizard && status.isMaster && wizardHubs) {
    return (
      <section>
        <h1>{t("identity.page.title")}</h1>
        <RecoverySetupWizard
          identityId={status.identityId}
          deviceLabel={status.deviceLabel}
          joined={joined}
          homeHubs={wizardHubs}
          policy={policy ?? null}
          start={wizard.start}
          openKind={wizard.openKind}
          drop={wizard.drop}
          extend={wizard.extend}
          actions={parked?.actions ?? actions}
          resume={parked?.state}
          onState={(state) => setRecoveryDraft(status.identityId, state && { wizard, state, actions: parked?.actions ?? actions })}
          onClose={() => {
            setRecoveryDraft(status.identityId, null);
            setParked(undefined);
            setWizard(null);
          }}
        />
      </section>
    );
  }

  // One guardian is edited on the one screen of simple recovery.
  const edit = (left = policy?.guardians.length ?? 0) => (left > 1 ? "guardians" : "simple");

  function removeReason(): string | null {
    if (!policy) return null;
    const left = policy.guardians.length - 1;
    if (left < 1) return t("identity.page.remove_min");
    if (left < policy.threshold) return t("identity.page.remove_below_k", { k: policy.threshold });
    return null;
  }

  function guardianLine(g: GuardianView): string {
    const parts: string[] = [];
    if (g.label) parts.push(t(GUARDIAN_KIND_KEY[g.kind]));
    if (g.place) parts.push(t("identity.guardian.kept", { place: placeText(t, g.place) }));
    if (g.addedAt) parts.push(t("identity.guardian.added", { date: formatDate(new Date(g.addedAt * 1000)) }));
    if (g.kind === "passkey" && g.passkeyHubs) parts.push(t("identity.guardian.registered_on", { list: g.passkeyHubs.map(hostOf).join(", ") }));
    if (g.kind === "admin" && g.adminHubUrl) parts.push(hostOf(g.adminHubUrl));
    return parts.join(" · ");
  }

  return (
    <section>
      <h1>
        {t("identity.page.title")}{" "}
        {identityNeedsAttention(status) && <WarningTriangle label={t("identity.page.attention")} />}
      </h1>

      {noHub && (
        <div className="identity-banner identity-banner-warning" role="status">
          <p className="identity-banner-text">{t("identity.page.no_hub")}</p>
          <div className="identity-banner-actions">
            <button type="button" className="btn-small" disabled={!status.isMaster} onClick={() => setWizard({ start: "hubs" })}>
              {t("identity.page.choose_hub")}
            </button>
          </div>
        </div>
      )}
      {!noHub && policy === null && (
        <div className="identity-banner identity-banner-warning" role="status">
          <p className="identity-banner-text">
            {t("identity.page.no_recovery")}
            {!status.isMaster && <> {t("identity.page.only_master_setup", { master })}</>}
          </p>
          <div className="identity-banner-actions">
            <button type="button" className="btn-small" disabled={!status.isMaster} onClick={() => setWizard({ start: "simple" })}>
              {t("identity.page.setup_recovery")}
            </button>
          </div>
        </div>
      )}
      {status.policy?.saveAgain && (
        <div className="identity-banner identity-banner-warning" role="status">
          <p className="identity-banner-text">{t("identity.page.save_again")}</p>
          <div className="identity-banner-actions">
            <button type="button" className="btn-small" disabled={!status.isMaster || locked} onClick={() => setWizard({ start: edit() })}>
              {t("identity.page.review")}
            </button>
          </div>
        </div>
      )}
      {!status.reviewPending && !status.policy?.saveAgain && policyNamesOtherHubs(status) && (
        <div className="identity-banner identity-banner-warning" role="status">
          <p className="identity-banner-text">{t("identity.page.policy_old_hubs")}</p>
          <div className="identity-banner-actions">
            <button type="button" className="btn-small" disabled={!status.isMaster || locked} onClick={() => setWizard({ start: edit() })}>
              {t("identity.page.review")}
            </button>
          </div>
        </div>
      )}
      {(status.policy?.behindHubs?.length ?? 0) > 0 && (
        <div className="identity-banner identity-banner-warning" role="status">
          <p className="identity-banner-text">
            {policyOnNoHub(status)
              ? t("identity.page.policy_nowhere")
              : t("identity.page.policy_behind", {
                  hubs: status.policy!.behindHubs!.map((h) => h.replace(/^https?:\/\//, "")).join(", "),
                  count: status.policy!.behindHubs!.length,
                })}
          </p>
          {policyOnNoHub(status) && !status.policy?.saveAgain && (
            <div className="identity-banner-actions">
              <button type="button" className="btn-small" disabled={!status.isMaster || locked} onClick={() => setWizard({ start: edit() })}>
                {t("identity.page.review")}
              </button>
            </div>
          )}
        </div>
      )}
      {status.reviewPending && !status.policy?.saveAgain && (
        <div className="identity-banner identity-banner-warning" role="status">
          <p className="identity-banner-text">{t("identity.page.after_recovery")}</p>
          <div className="identity-banner-actions">
            <button type="button" className="btn-small" disabled={!status.isMaster || locked} onClick={() => setWizard({ start: edit() })}>
              {t("identity.page.review")}
            </button>
          </div>
        </div>
      )}

      <div className="vs-group">
        <h2 className="vs-group-title">{t("identity.page.identity")}</h2>
        <SettingsCard>
          <SettingsListRow title={t("identity.page.identity_id")} description={<code>{formatPubkey(status.identityId)}</code>} />
          <SettingsListRow
            title={status.deviceLabel || t("identity.page.this_device")}
            description={cutOff ? t("identity.notice.detached") : status.isMaster ? t("identity.page.this_is_master") : t("identity.page.this_is_linked", { master })}
          >
            <span className={`device-badge ${status.isMaster && !cutOff ? "device-badge-master" : ""}`}>
              {cutOff ? t("identity.badge.unlinked") : status.isMaster ? t("identity.badge.master") : t("identity.badge.linked")}
            </span>
          </SettingsListRow>
        </SettingsCard>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("identity.page.home_hubs")}</h2>
        <SettingsCard>
          {status.homeHubs === null && <p className="muted vs-row">{t(hubsLate ? "identity.page.hubs_unknown" : "modal.loading")}</p>}
          {status.homeHubs?.length === 0 && <p className="md-empty">{t("identity.page.hubs_none")}</p>}
          {status.homeHubs?.map((h, i) => (
            <SettingsListRow key={h} title={hostOf(h)} description={i === 0 ? `${h} · ${t("identity.page.main_hub")}` : h} />
          ))}
        </SettingsCard>
        <p className="muted sc-hint">{t("identity.wizard.hubs.lead")}</p>
        <div className="st-actions">
          <button type="button" className="btn-small" disabled={!!editReason || status.homeHubs === null} title={editReason ?? undefined} onClick={() => setWizard({ start: "hubs" })}>
            {t("identity.page.change_hubs")}
          </button>
        </div>
        {editReason && !noHub && <p className="muted">{editReason}</p>}
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("identity.page.recovery")}</h2>
        {noHub && <p className="muted">{t("identity.needs_home_hub")}</p>}
        {policy === undefined && !noHub && <p className="muted">{t("identity.page.policy_unknown")}</p>}
        {policy === null && !noHub && <SettingsCard><p className="md-empty">{t("identity.page.guardians_none")}</p></SettingsCard>}
        {policy && (
          <>
            <p className="st-lead">{t("identity.wizard.review.summary", { k: policy.threshold, n: policy.guardians.length, days: policy.waitDays, hubs: policy.homeHubs.map(hostOf).join(", ") })}</p>
            <SettingsCard>
              {policy.guardians.map((g) => {
                const dead = g.kind === "passkey" && g.passkeyHubs && g.passkeyHubs.length > 0 && g.unreachableHubs?.length === g.passkeyHubs.length;
                // A home hub added since the passkey was registered: the design
                // asks to register it there too (identity-recovery-guardians.md §4).
                const same = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
                const home = status.homeHubs ?? [];
                // Extending needs the passkey on a home hub still in the list: one
                // held only by hubs that left is gone from the next policy, and
                // the page asks for a review instead.
                const kept = g.passkeyHubs?.some((p) => home.some((h) => same(p, h))) ?? false;
                const missing = g.kind === "passkey" && g.passkeyHubs && kept
                  ? home.filter((h) => !g.passkeyHubs!.some((p) => same(p, h)))
                  : [];
                return (
                  <SettingsListRow
                    key={g.factorId}
                    title={g.label || t(GUARDIAN_KIND_TITLE_KEY[g.kind])}
                    description={
                      <>
                        {guardianLine(g)}
                        {g.unreachableHubs?.filter(() => !dead).map((h) => (
                          <span key={h} className="identity-warning-text jn-line">{t("identity.guardian.unreachable", { hub: hostOf(h) })}</span>
                        ))}
                        {dead && <span className="error-text jn-line">{t("identity.guardian.unusable")}</span>}
                        {missing.length > 0 && (
                          <span className="identity-warning-text jn-line">{t("identity.guardian.not_registered_on", { list: missing.map(hostOf).join(", ") })}</span>
                        )}
                      </>
                    }
                  >
                    {missing.length > 0 && (
                      <button type="button" className="btn-small" disabled={!!editReason} title={editReason ?? undefined} onClick={() => setWizard({ start: edit(), extend: g.factorId })}>
                        {t("identity.wizard.passkey.extend")}
                      </button>
                    )}
                    <button type="button" className="btn-small" disabled={!!editReason} title={editReason ?? undefined} onClick={() => setWizard({ start: edit(), openKind: g.kind, drop: g.factorId })}>
                      {t("identity.guardian.replace")}
                    </button>
                    <button
                      type="button"
                      className="btn-small"
                      disabled={!!editReason || !!removeReason()}
                      title={editReason ?? removeReason() ?? undefined}
                      onClick={() => setWizard({ start: edit(policy.guardians.length - 1), drop: g.factorId })}
                    >
                      {t("identity.guardian.remove")}
                    </button>
                  </SettingsListRow>
                );
              })}
            </SettingsCard>
            {removeReason() && <p className="muted">{removeReason()}</p>}
            <div className="st-actions">
              <button
                type="button"
                className="btn-small"
                disabled={!!editReason}
                title={editReason ?? undefined}
                onClick={() => {
                  const old = policy.guardians.find((g) => g.kind === "phrase");
                  setWizard({ start: old ? edit() : "guardians", openKind: "phrase", drop: old?.factorId });
                }}
              >
                {t("identity.page.regenerate_phrase")}
              </button>
              <button type="button" className="btn-small" disabled={!!editReason} title={editReason ?? undefined} onClick={() => setWizard({ start: edit() })}>
                {t(policy.guardians.length > 1 ? "identity.page.change_policy" : "identity.page.change_wait")}
              </button>
              {policy.guardians.length === 1 && (
                <button type="button" className="btn-small" disabled={!!editReason} title={editReason ?? undefined} onClick={() => setWizard({ start: "guardians" })}>
                  {t("identity.wizard.simple.stronger")}
                </button>
              )}
            </div>
            {editReason && <p className="muted">{editReason}</p>}
          </>
        )}
      </div>
    </section>
  );
}
