import { identityErrorText } from "../../utils/identityErrorText";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { FriendApprovalView } from "../../identityTypes";
import { hubErrorText } from "../../utils/hubErrorText";

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** A friend's recovery waiting for this user, in Activity (identity-control-ux.md §6). */
export function FriendApprovalCard({ approval, name, onApprove, onDecline }: {
  approval: FriendApprovalView;
  /** The friend's name, resolved by the app. */
  name: string;
  onApprove: () => Promise<void>;
  onDecline: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function approve() {
    setBusy(true);
    setError(null);
    try {
      await onApprove();
    } catch (e) {
      setError(identityErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (approval.over) {
    return (
      <div className="friend-approval" role="group" aria-label={t("recover.friend.aria", { name })}>
        <p>{t("recover.friend.over", { name })}</p>
        <div className="st-actions">
          <button type="button" className="btn-small" onClick={onDecline}>{t("identity.notice.dismiss")}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="friend-approval" role="group" aria-label={t("recover.friend.aria", { name })}>
      <p>{t("recover.friend.body", { name, hub: hostOf(approval.runningHubUrl), device: approval.deviceLabel || t("identity.recovery_banner.unknown_device") })}</p>
      {approval.fingerprint && <p className="muted">{t("recover.friend.request", { fingerprint: approval.fingerprint })}</p>}
      <p className="identity-warning-text">{t("recover.friend.only_if", { name })}</p>
      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
      <div className="st-actions">
        <button type="button" className="btn-small" disabled={busy} onClick={onDecline}>{t("recover.friend.decline")}</button>
        <button type="button" className="btn-small btn-primary" disabled={busy} onClick={() => void approve()}>{t("recover.friend.approve")}</button>
      </div>
    </div>
  );
}
