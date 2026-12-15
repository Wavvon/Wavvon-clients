import { useTranslation } from "react-i18next";
import type { OfferedLanguage } from "../languages/languageNotice";

export function HubLanguageNotice({ offered, onChoose, onDismiss }: {
  offered: readonly OfferedLanguage[];
  onChoose: (id: string) => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="update-banner" role="status" aria-live="polite">
      <div className="update-banner-content">
        <span className="update-banner-text">{t("hub.language_notice.offers")}</span>
        <div className="update-banner-actions">
          {offered.map((l) => (
            <button key={l.id} type="button" className="primary" onClick={() => onChoose(l.id)}>{l.name}</button>
          ))}
        </div>
      </div>
      <div className="update-banner-actions">
        <button type="button" onClick={onDismiss}>{t("hub.language_notice.dismiss")}</button>
      </div>
    </div>
  );
}
