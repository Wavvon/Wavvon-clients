import { useTranslation } from "react-i18next";
import { hubErrorText } from "../utils/hubErrorText";

interface Props {
  message: string;
  onRetry: () => void;
}

export function ErrorRetry({ message, onRetry }: Props) {
  const { t } = useTranslation();
  return (
    <div className="error-retry">
      <p className="error-text">{hubErrorText(message)}</p>
      <button className="btn-secondary" onClick={onRetry}>{t("modal.retry")}</button>
    </div>
  );
}
