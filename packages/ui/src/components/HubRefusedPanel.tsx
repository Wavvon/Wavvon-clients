import { useState } from "react";
import { useTranslation } from "react-i18next";
import { parseHubInput, type HubRefusal } from "@wavvon/core";
import { errorText, hubErrorText } from "../utils/hubErrorText";

interface Props {
  hubName: string;
  refusal: HubRefusal;
  onRedeemInvite: ((code: string) => Promise<void>) | null;
  onRemoveHub: () => void;
}

export function HubRefusedPanel({ hubName, refusal, onRedeemInvite, onRemoveHub }: Props) {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A refusal the client recognises is said in the reader's language; only an unknown one echoes the hub.
  const reasonText =
    refusal.kind === "invite_required" ? t("hub.refused.reason_invite_required")
    : refusal.kind === "banned" ? t("hub.refused.reason_banned")
    : t("hub.refused.reason", { reason: refusal.reason });

  async function redeem() {
    setBusy(true);
    setError(null);
    try {
      // The whole invite link works as well as its code.
      await onRedeemInvite?.(parseHubInput(code)?.inviteCode || code.trim());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="empty-state pending-approval hub-refused">
      <h1>{t("hub.refused.title")}</h1>
      <p>{t("hub.refused.body", { hub: hubName || t("app.approval.this_hub") })}</p>
      <p className="muted" role="alert">{reasonText}</p>
      {refusal.kind === "invite_required" && onRedeemInvite && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) void redeem();
          }}
        >
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={t("hub.refused.invite_placeholder")}
            aria-label={t("hub.refused.invite_placeholder")}
          />
          <button type="submit" className="primary" disabled={busy || !code.trim()}>
            {t("hub.refused.invite_submit")}
          </button>
          {error && <p className="error">{hubErrorText(error)}</p>}
        </form>
      )}
      <button type="button" className="btn-secondary" onClick={onRemoveHub}>
        {t("hub.refused.remove")}
      </button>
    </div>
  );
}
