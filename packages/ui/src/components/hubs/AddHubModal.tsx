import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { hasHubAddress, parseHubInput } from "@wavvon/core";
import { FocusTrap } from "../FocusTrap";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { hubErrorText } from "../../utils/hubErrorText";

type HubPreview =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ok"; url: string; name: string; description?: string | null; icon?: string | null; invite_only?: boolean; min_security_level?: number }
  | { state: "error"; message: string };

interface Props {
  hubUrl: string;
  onHubUrlChange: (v: string) => void;
  hubPreview: HubPreview;
  loading: boolean;
  error: string | null;
  /** True once the invite's `?fp=`/`#fp=` fingerprint was verified against the hub's /info (lan-mode.md §5). */
  onAdd: () => void;
  onClose: () => void;
  /** Opens the public hub directory instead of adding by URL. */
  onBrowse?: () => void;
  /** The client has no public directory yet: the browse button is shown greyed with the reason. */
  directoryUnavailable?: boolean;
}

export function AddHubModal({ hubUrl, onHubUrlChange, hubPreview, loading, error, onAdd, onClose, onBrowse, directoryUnavailable }: Props) {
  useCloseOnEscape(onClose);
  const { t } = useTranslation();
  // The hint asks for an invite link, so it has nothing to say once the
  // address already carries one.
  const empty = !hasHubAddress(hubUrl);
  const carriesInvite = !!parseHubInput(hubUrl)?.inviteCode;
  return (
    <div className="modal-overlay join-flow-overlay" onClick={onClose}>
      <FocusTrap>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="add-hub-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="add-hub-title">{t("hub.add_modal.title")}</h3>
        <p className="muted" style={{ marginBottom: "var(--space-3)" }}><Trans i18nKey="hub.add_modal.intro" components={{ code: <code /> }} /></p>
        <input
          type="text"
          value={hubUrl}
          onChange={(e) => onHubUrlChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !empty) onAdd();
            if (e.key === "Escape") onClose();
          }}
          placeholder={t("hub.add_modal.url_placeholder")}
          autoFocus
        />
        {hubPreview.state === "loading" && (
          <p className="muted hub-preview-status">{t("welcome.looking_up")}</p>
        )}
        {hubPreview.state === "error" && !error && (
          <p className="hub-preview-error">{hubPreview.message}</p>
        )}
        {hubPreview.state === "ok" && (
          <div className="hub-preview">
            <p className="muted hub-preview-status" style={{ margin: 0 }}>
              {t("hub.reachable")}
            </p>
            {hubPreview.invite_only && !carriesInvite && (
              <p className="muted hub-preview-warn">
                🔒 {t("hub.invite_only_hint")}
              </p>
            )}
            {(hubPreview.min_security_level ?? 0) > 0 && (
              <p className="muted hub-preview-warn">
                ⚙️ {t("welcome.pow_required")}{" "}
                {(hubPreview.min_security_level ?? 0) >= 20
                  ? t("welcome.pow_high")
                  : (hubPreview.min_security_level ?? 0) >= 15
                  ? t("welcome.pow_medium")
                  : t("welcome.pow_low")}
              </p>
            )}
          </div>
        )}
        <div className="modal-actions">
          <button onClick={onClose} className="btn-secondary">{t("modal.cancel")}</button>
          <button onClick={onAdd} disabled={loading || empty}>
            {loading ? t("hub.connecting") : t("hub.add_modal.connect")}
          </button>
        </div>
        {error && <div className="error">{hubErrorText(error)}</div>}
        {(onBrowse || directoryUnavailable) && (
          <p style={{ marginTop: "var(--space-3)", textAlign: "center" }}>
            <button
              className="btn-secondary"
              onClick={onBrowse}
              disabled={!onBrowse}
              title={onBrowse ? undefined : t("directory.unavailable")}
              style={{ fontSize: "0.875em" }}
            >
              {t("welcome.browse_hubs")}
            </button>
          </p>
        )}
      </div>
      </FocusTrap>
    </div>
  );
}
