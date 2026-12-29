import { useState } from "react";
import { useTranslation } from "react-i18next";

interface Props {
  /** Automatic attempts are running: said in the text, never a reason to
   *  refuse a manual one (#931). */
  reconnecting: boolean;
  /** A manual attempt; the button waits for it when it returns a promise. */
  onReconnect: () => void | Promise<void>;
}

export function ReconnectBanner({ reconnecting, onReconnect }: Props) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  async function reconnectNow() {
    setBusy(true);
    try {
      await onReconnect();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="reconnect-banner">
      <span>{reconnecting ? t("reconnect.reconnecting") : t("reconnect.disconnected")}</span>
      <button
        className="btn-small"
        onClick={() => void reconnectNow()}
        disabled={busy}
      >
        {busy ? t("reconnect.working") : t("reconnect.button")}
      </button>
    </div>
  );
}
