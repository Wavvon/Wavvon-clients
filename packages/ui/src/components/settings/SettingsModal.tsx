import React, { useRef } from "react";
import { createPortal } from "react-dom";
import { FocusTrap } from "../FocusTrap";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { CloseGuardContext, type CloseGuardRef } from "./CloseGuard";

/**
 * The frame for user settings and hub settings: a large dialog over the
 * dimmed app, so closing it lands back where you were. Escape and a click
 * outside ask the page first (see `useCloseGuard`). Mounted on
 * document.body, outside any layout rule. Full screen on a phone.
 */
export function SettingsModal({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const guard: CloseGuardRef = useRef(null);
  const requestClose = () => { if (!guard.current?.()) onClose(); };
  useCloseOnEscape(requestClose);

  return createPortal(
    <FocusTrap>
      <div className="settings-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose(); }}>
        <div className="settings-modal" role="dialog" aria-modal="true">
          <CloseGuardContext.Provider value={guard}>{children}</CloseGuardContext.Provider>
        </div>
      </div>
    </FocusTrap>,
    document.body,
  );
}
