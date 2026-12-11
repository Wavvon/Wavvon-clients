import { useTranslation } from "react-i18next";
import type { AwaySummary } from "../../utils/activity";

interface Props {
  summary: AwaySummary;
  onOpenActivity: () => void;
  onDismiss: () => void;
}

/** The start summary when the system notification is not allowed. */
export function AwaySummaryNotice({ summary, onOpenActivity, onDismiss }: Props) {
  const { t } = useTranslation();
  return (
    <div className="away-notice" role="status" aria-live="polite">
      <div className="away-notice-text">
        <strong>{t("activity.away.title")}</strong>
        <span>{t("activity.away.body", { ...summary })}</span>
      </div>
      <div className="away-notice-actions">
        <button type="button" className="btn-small primary" onClick={() => { onOpenActivity(); onDismiss(); }}>
          {t("activity.away.open")}
        </button>
        <button type="button" className="btn-small" onClick={onDismiss}>
          {t("activity.away.dismiss")}
        </button>
      </div>
    </div>
  );
}
