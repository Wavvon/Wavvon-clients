import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorText } from "../../utils/hubErrorText";

/** The one-off badge grant, for a hub that has no badge catalogue. */
export function LegacyBadgeGrant({ grant }: {
  grant: (subjectPubkey: string, label: string, description?: string, icon?: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [target, setTarget] = useState("");
  const [label, setLabel] = useState("");
  const [icon, setIcon] = useState("");
  const [status, setStatus] = useState("");

  async function submit() {
    if (!target.trim() || !label.trim()) return;
    setStatus(t("hub.admin.certs.badge.granting"));
    try {
      await grant(target.trim(), label.trim(), undefined, icon.trim() || undefined);
      setStatus(t("hub.admin.certs.badge.granted", { label: label.trim() }));
      setTarget("");
      setLabel("");
      setIcon("");
      setTimeout(() => setStatus(""), 2500);
    } catch (e) {
      setStatus(errorText(e));
    }
  }

  return (
    <div className="certs-legacy-badge">
      <p className="muted">{t("hub.admin.certs.badge.hint")}</p>
      <div className="settings-row" style={{ flexWrap: "wrap", gap: "var(--space-2)" }}>
        <input type="text" value={target} onChange={(e) => setTarget(e.target.value)}
          placeholder={t("hub.admin.certs.manual.placeholder")} aria-label={t("hub.admin.certs.manual.placeholder")} style={{ flex: 1, minWidth: 160 }} />
        <input type="text" value={label} onChange={(e) => setLabel(e.target.value)}
          placeholder={t("hub.admin.certs.badge.name_placeholder")} aria-label={t("hub.admin.certs.badge.name_placeholder")}
          style={{ flex: 1, minWidth: 140 }} />
        <input type="text" value={icon} onChange={(e) => setIcon(e.target.value)}
          placeholder={t("hub.admin.certs.badge.icon_placeholder")} aria-label={t("hub.admin.certs.badge.icon_aria")}
          style={{ width: 90 }} />
        <button className="btn-primary" onClick={() => void submit()} disabled={!target.trim() || !label.trim()}>
          {t("hub.admin.certs.badge.grant")}
        </button>
      </div>
      {status && <p className="muted" style={{ fontSize: "var(--text-sm)" }}>{status}</p>}
    </div>
  );
}
