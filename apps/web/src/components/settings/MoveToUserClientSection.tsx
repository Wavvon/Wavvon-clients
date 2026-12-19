import { useTranslation } from "react-i18next";
import { USER_CLIENT_URL } from "../../constants";

// The hub build's way to the multi-hub client (decisions.md 2026-08-25). An
// identity no longer moves as a key (identity-control.md: one master device,
// linked devices), so the user client becomes a device linked from here:
// it opens on "Link to a device" and takes the code from Settings → Devices.
// Rendered only where USER_CLIENT_URL is set, which is the hub build.
export function MoveToUserClientSection({ onOpenDevices }: { onOpenDevices: () => void }) {
  const { t } = useTranslation();
  const target = USER_CLIENT_URL;
  if (!target) return null;
  return (
    <div className="vs-group handover-move">
      <h2 className="vs-group-title">{t("handover.move.label")}</h2>
      <p className="st-lead">{t("handover.move.link_hint")}</p>
      <div className="st-actions">
        <a className="btn-small" href={target} target="_blank" rel="noreferrer">{t("handover.move.open_user_client")}</a>
        <button type="button" className="btn-small" onClick={onOpenDevices}>{t("handover.move.open_devices")}</button>
      </div>
    </div>
  );
}
