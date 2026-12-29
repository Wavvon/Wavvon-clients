import { useState } from "react";
import { useTranslation } from "react-i18next";

interface Props {
  hubName: string;
  onRetry: () => Promise<void>;
  onRemoveHub: () => void;
}

/** In place of a saved hub's channels while it does not answer. */
export function HubUnreachablePanel({ hubName, onRetry, onRemoveHub }: Props) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <div className="empty-state pending-approval">
      <h1>{t("hub.unreachable.title", { hub: hubName })}</h1>
      <p role="status">{t("hub.unreachable.body")}</p>
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={() => { setBusy(true); void onRetry().finally(() => setBusy(false)); }}
      >
        {t("modal.retry")}
      </button>
      <button type="button" className="btn-secondary" onClick={onRemoveHub}>
        {t("hub.refused.remove")}
      </button>
    </div>
  );
}
