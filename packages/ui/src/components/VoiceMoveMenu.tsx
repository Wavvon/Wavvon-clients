import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { HoverSubmenu } from "./HoverSubmenu";

export interface VoiceMoveChannelOption {
  id: string;
  name: string;
}

interface Props {
  displayName: string;
  position: { x: number; y: number };
  channels: VoiceMoveChannelOption[];
  /** Omit when the viewer cannot move members. */
  onMove?: (channelId: string) => void;
  /** Omit when the viewer cannot kick from voice or the hub lacks `voice.kick`. */
  onKick?: () => void;
  onClose: () => void;
}

/** Right-click menu on a voice roster participant — "Move to channel…"
 *  (a hover submenu with the channel picker, events.md §7.1 Phase 1 client
 *  surface) and "Kick from voice". */
export function VoiceMoveMenu({ displayName, position, channels, onMove, onKick, onClose }: Props) {
  const { t } = useTranslation();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="context-menu-overlay"
      onClick={onClose}
      onContextMenu={(e) => { e.preventDefault(); onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 9998 }}
    >
      <div
        className="context-menu"
        style={{ position: "fixed", top: position.y, left: position.x, zIndex: 9999, minWidth: 200 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="context-menu-header">{displayName}</div>
        {onMove && <HoverSubmenu
          trigger={<button className="context-menu-item context-menu-submenu-trigger">{t("voice.move.menu_item")} ▸</button>}
        >
          {channels.length === 0 ? (
            <div style={{ padding: "6px 14px", fontSize: "var(--text-sm)", color: "var(--text-muted)" }}>
              {t("voice.move.no_channels")}
            </div>
          ) : (
            channels.map((c) => (
              <button
                key={c.id}
                className="context-menu-item context-menu-subitem"
                onClick={() => { onMove?.(c.id); onClose(); }}
              >
                {c.name}
              </button>
            ))
          )}
        </HoverSubmenu>}
        {onKick && (
          <button className="context-menu-item danger" onClick={() => { onKick(); onClose(); }}>
            {t("voice.kick.menu_item")}
            <span className="muted" style={{ display: "block", fontSize: "var(--text-xs)" }}>{t("voice.kick.hint")}</span>
          </button>
        )}
      </div>
    </div>
  );
}
