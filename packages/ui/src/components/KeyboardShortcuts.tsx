import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { FocusTrap } from "./FocusTrap";
import { KEYBIND_ACTIONS, formatBinding, type Keybindings } from "../keybinds/keybinds";

// Each action is the catalog key `shortcuts.action.<id>`. Two rows share the
// same binding, so the id is what keeps them distinct as React keys too.
// These are the keys of lists, menus and the composer, which belong to the
// element that has focus and are not rebound; the app shortcuts come from the
// user's own bindings, so the sheet shows what the keys do.
const FIXED: { binding: string; id: string }[] = [
  { binding: "Esc", id: "close" },
  { binding: "Enter", id: "send" },
  { binding: "Shift+Enter", id: "newline" },
  { binding: "↑ / ↓", id: "messages" },
  { binding: "↑ / ↓", id: "lists" },
  { binding: "←", id: "collapse" },
  { binding: "→", id: "expand" },
  { binding: "Home / End", id: "home_end" },
];

export function KeyboardShortcuts({ bindings, onClose }: { bindings: Keybindings; onClose: () => void }) {
  const { t } = useTranslation();
  const rows = [
    ...KEYBIND_ACTIONS
      .filter((id) => bindings[id])
      .map((id) => ({ id, binding: formatBinding(bindings[id]) })),
    ...FIXED,
  ];
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <FocusTrap>
        <div className="modal keyboard-shortcuts-modal" onClick={(e) => e.stopPropagation()}>
          <h3>{t("shortcuts.title")}</h3>
          <table className="keyboard-shortcuts-table">
            <thead>
              <tr>
                <th>{t("shortcuts.col.binding")}</th>
                <th>{t("shortcuts.col.action")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={`${s.binding}-${s.id}`}>
                  <td><kbd className="kbd">{s.binding}</kbd></td>
                  <td>{t(`shortcuts.action.${s.id}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="modal-actions" style={{ marginTop: "var(--space-4)" }}>
            <button onClick={onClose}>{t("modal.close")}</button>
          </div>
        </div>
      </FocusTrap>
    </div>
  );
}
