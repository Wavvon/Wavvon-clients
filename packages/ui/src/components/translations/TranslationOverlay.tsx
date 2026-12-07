import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { FocusTrap } from "../FocusTrap";

/** A full-window layer over everything, settings included, with the focus held inside. */
export function TranslationOverlay({ label, children }: { label: string; children: ReactNode }) {
  return createPortal(
    <div className="tr-overlay">
      <FocusTrap>
        <div className="tr-editor" role="dialog" aria-modal="true" aria-label={label}>{children}</div>
      </FocusTrap>
    </div>,
    document.body,
  );
}
