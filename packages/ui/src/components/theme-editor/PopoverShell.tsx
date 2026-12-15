import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

interface Props {
  title: string;
  onClose: () => void;
  /** Where it sits over the preview, next to the part it was opened from. */
  place: string;
  children: ReactNode;
}

/** The panel every popover of the editor shares: a title, a close button, then its controls. */
export function PopoverShell({ title, onClose, place, children }: Props) {
  const { t } = useTranslation();
  return (
    <div className="te-popover" data-place={place} role="dialog" aria-label={title}>
      <div className="te-popover-head">
        <b>{title}</b>
        <button type="button" className="te-popover-close" aria-label={t("modal.close")} onClick={onClose}>×</button>
      </div>
      {children}
    </div>
  );
}
