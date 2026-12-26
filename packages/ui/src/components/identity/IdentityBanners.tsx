import { identityErrorText } from "../../utils/identityErrorText";
import { useEffect, useRef, useState } from "react";
import i18n from "@wavvon/i18n";
import { useTranslation } from "react-i18next";
import { GUARDIAN_KIND_KEY, type GuardianKind, type IdentityNotice, type IdentityStatus, type PendingRecoveryView } from "../../identityTypes";
import { hubErrorText } from "../../utils/hubErrorText";

/** "recovery phrase, authenticator app": the kinds, in words, for the banners. */
export function guardianKindList(t: (k: string) => string, kinds: GuardianKind[]): string {
  return [...new Set(kinds)].map((k) => t(GUARDIAN_KIND_KEY[k])).join(", ");
}

function when(unix: number | null): string {
  if (!unix) return "";
  return new Date(unix * 1000).toLocaleString(i18n.language, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

function day(unix: number): string {
  return new Date(unix * 1000).toLocaleDateString(i18n.language, { day: "numeric", month: "long" });
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

interface RecoveryBannerProps {
  status: IdentityStatus | null;
  /** Master only: cancels the request on every home hub. */
  onCancel: (requestHash: string) => Promise<void>;
  /** "It's me": the user recognises the request; the banner hides on this device. */
  onItsMe: (requestHash: string) => void;
  /** Request hashes the user answered "It's me" to. */
  acknowledged?: ReadonlySet<string>;
}

/**
 * The red banner on every screen while a recovery of this identity runs
 * (identity-control-ux.md §6): Cancel on the master, nothing to press on a
 * linked device, and no Cancel once every guardian is proven.
 */
export function RecoveryInProgressBanner({ status, onCancel, onItsMe, acknowledged }: RecoveryBannerProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!status) return null;
  const open = status.recoveries.filter((r) => !acknowledged?.has(r.requestHash));
  if (!open.length) return null;

  async function cancel(r: PendingRecoveryView) {
    setBusy(r.requestHash);
    setError(null);
    try {
      await onCancel(r.requestHash);
    } catch (e) {
      setError(identityErrorText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {open.map((r) => (
        <div key={r.requestHash} className="identity-banner identity-banner-danger" role="alert">
          <div className="identity-banner-text">
            <p>
              {t("identity.recovery_banner.body", {
                device: r.deviceLabel || t("identity.recovery_banner.unknown_device"),
                hub: hostOf(r.runningHub),
                since: day(r.openedAt),
              })}
              {r.provenKinds.length > 0 && <> {t("identity.recovery_banner.proven", { list: guardianKindList(t, r.provenKinds) })}</>}
            </p>
            {r.locked && <p>{t("identity.recovery_banner.locked", { when: when(r.waitEndsAt) })}</p>}
            {!r.locked && r.earlier && <p>{t("identity.recovery_banner.earlier")}</p>}
            {!r.locked && !r.earlier && !status.isMaster && (
              <p>{t("identity.recovery_banner.slave", { master: status.masterLabel ?? t("identity.master_unknown") })}</p>
            )}
            {error && <p className="identity-banner-error">{hubErrorText(error)}</p>}
          </div>
          {status.isMaster && (
            <div className="identity-banner-actions">
              {!r.locked && !r.earlier && (
                <button type="button" className="btn-small" disabled={busy === r.requestHash} onClick={() => void cancel(r)}>
                  {t("identity.recovery_banner.cancel")}
                </button>
              )}
              <button type="button" className="btn-small" onClick={() => onItsMe(r.requestHash)}>
                {t("identity.recovery_banner.its_me")}
              </button>
            </div>
          )}
        </div>
      ))}
    </>
  );
}

interface NoticesProps {
  notices: IdentityNotice[];
  onDismiss: (id: string) => void;
  /** Opens Settings → Identity & recovery. */
  onOpenGuardians: () => void;
  /** This device was unlinked: removes the account from this device. */
  onRemoveAccount: () => void;
  /** Opens that hub's recovery requests in its admin page. */
  onOpenRecoveryQueue: (hubId: string) => void;
}

/** The notices each device shows once: the master changed, a device about to
 *  be detached, this device unlinked, a recovery that was cancelled. */
export function IdentityNoticesBar({ notices, onDismiss, onOpenGuardians, onRemoveAccount, onOpenRecoveryQueue }: NoticesProps) {
  const { t } = useTranslation();
  if (!notices.length) return null;
  return (
    <>
      {notices.map((n) => {
        let text: string;
        let action: { label: string; run: () => void } | null = null;
        let danger = false;
        switch (n.kind) {
          case "master_changed":
            text = t("identity.notice.master_changed", { device: n.masterLabel });
            break;
          case "recovery_cancelled":
            text = t("identity.notice.recovery_cancelled", { list: guardianKindList(t, n.provenKinds), count: n.provenKinds.length });
            action = { label: t("identity.notice.open_guardians"), run: onOpenGuardians };
            break;
          case "idle_warning":
            text = t("identity.notice.idle_warning", { device: n.label, date: day(n.detachesAt) });
            break;
          case "device_detached":
            text = n.idleDays ? t("identity.notice.detached_idle", { days: n.idleDays }) : t("identity.notice.detached");
            action = { label: t("identity.notice.remove_account"), run: onRemoveAccount };
            danger = true;
            break;
          case "upgrade_unlinked":
            text = t("identity.notice.upgrade_unlinked", { list: n.labels.map((l) => l || t("identity.unnamed")).join(", ") });
            break;
          case "devices_unlinked":
            text = t("identity.notice.devices_unlinked", { list: n.labels.join(", ") });
            break;
          case "guardian_answered":
            text = t(n.accepted ? "identity.notice.guardian_accepted" : "identity.notice.guardian_declined", { name: n.name });
            if (n.accepted) action = { label: t("identity.notice.open_guardians"), run: onOpenGuardians };
            break;
          case "recovery_admin_pending":
            text = t("identity.notice.recovery_admin_pending", { hub: n.hubName });
            action = { label: t("identity.notice.open_recovery_queue"), run: () => { onOpenRecoveryQueue(n.hubId); onDismiss(n.id); } };
            break;
        }
        return (
          <div key={n.id} className={`identity-banner ${danger ? "identity-banner-danger" : "identity-banner-info"}`} role="status">
            <p className="identity-banner-text">{text}</p>
            <div className="identity-banner-actions">
              {action && <button type="button" className="btn-small" onClick={action.run}>{action.label}</button>}
              {n.kind !== "device_detached" && (
                <button type="button" className="btn-small" onClick={() => onDismiss(n.id)}>{t("identity.notice.dismiss")}</button>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Every screen's identity banners, stacked over the app: a recovery in
 *  progress first, then the notices. */
export function IdentityBannerStack(props: RecoveryBannerProps & Omit<NoticesProps, "notices">) {
  const { status, onCancel, onItsMe, acknowledged, ...notices } = props;
  const ref = useRef<HTMLDivElement>(null);
  // The panes under the top bar move down by the stack's height, so a banner
  // takes its own space and never covers a control.
  useEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!el) return;
    const set = () => root.style.setProperty("--identity-banners-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.setProperty("--identity-banners-h", "0px");
    };
  }, [status]);
  if (!status) return null;
  return (
    <div className="identity-banners" ref={ref}>
      <RecoveryInProgressBanner status={status} onCancel={onCancel} onItsMe={onItsMe} acknowledged={acknowledged} />
      <IdentityNoticesBar notices={status.notices} {...notices} />
    </div>
  );
}
