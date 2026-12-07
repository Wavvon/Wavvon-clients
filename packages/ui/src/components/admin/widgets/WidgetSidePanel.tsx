import { useTranslation } from "react-i18next";
import { WIDGET_NAME_MAX } from "./widgetModel";

interface Props {
  name: string;
  code: string;
  copied: boolean;
  onName: (name: string) => void;
  onCopy: () => void;
}

export function WidgetSidePanel({ name, code, copied, onName, onCopy }: Props) {
  const { t } = useTranslation();
  return (
    <div className="wg-side">
      <label className="wg-label" htmlFor="wg-name">{t("hub.admin.widgets.name")}</label>
      <input id="wg-name" value={name} maxLength={WIDGET_NAME_MAX} onChange={(e) => onName(e.target.value)} />
      <span className="wg-label wg-label-gap">{t("hub.admin.widgets.code")}</span>
      <div className="hv-mono wg-code">{code}</div>
      <button type="button" className="btn-small wg-copy" onClick={onCopy}>{copied ? t("modal.copied") : t("modal.copy")}</button>
      <span className="wg-note">{t("hub.admin.widgets.code_note")}</span>
    </div>
  );
}
