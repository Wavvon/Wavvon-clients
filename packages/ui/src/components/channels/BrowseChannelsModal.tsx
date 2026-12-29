import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Channel } from "@wavvon/core";
import { FocusTrap } from "../FocusTrap";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { Switch } from "../settings/Switch";
import { browseGroupsByAlliance, isShown } from "./browseChannels";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

interface Props {
  /** Every channel the member can read: the hub sends no other kind. */
  channels: Channel[];
  /** Channels of this hub with unread messages, hidden ones included. */
  unread: Record<string, boolean>;
  onSetShown: (channelIds: string[], shown: boolean) => Promise<void>;
  /** Offered when the hub has an onboarding survey to answer again. */
  onChangeAnswers?: () => void;
  onClose: () => void;
}

/** Browse channels (channel-browse.md): every channel the member can read,
 *  grouped by category, each with its own Show switch and one per category.
 *  A channel the member cannot read is not here: the hub never sends it. */
export function BrowseChannelsModal({ channels, unread, onSetShown, onChangeAnswers, onClose }: Props) {
  useCloseOnEscape(onClose);
  const { t } = useTranslation();
  const groups = useMemo(() => browseGroupsByAlliance(channels), [channels]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function set(ids: string[], shown: boolean) {
    setBusy(true);
    setError(null);
    try {
      await onSetShown(ids, shown);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="browse-channels-title"
    >
      <FocusTrap>
        <div className="modal browse-channels" onClick={(e) => e.stopPropagation()}>
          <h3 id="browse-channels-title">{t("channel.browse.title")}</h3>
          <p className="muted">{t("channel.browse.intro")}</p>
          {error && <div className="error">{hubErrorText(error)}</div>}

          {groups.length === 0 && <p className="muted">{t("channel.browse.empty")}</p>}

          {groups.map((g) => {
            const ids = g.channels.map((c) => c.id);
            const allShown = g.channels.every(isShown);
            const groupName = [...(g.alliance ? [`🤝 ${g.alliance.name}`] : []), ...g.path].join(" › ") || t("channel.browse.no_category");
            return (
              <section key={`${g.alliance?.id ?? ""}/${g.category?.id ?? "root"}`} className="settings-section browse-channels-group">
                <div className="browse-channels-row browse-channels-category">
                  <span className="browse-channels-name">{groupName}</span>
                  {(g.category || g.alliance) && (
                    <Switch
                      label={t("channel.browse.show_category", { category: groupName })}
                      checked={allShown}
                      disabled={busy}
                      onChange={(v) => void set(ids, v)}
                    />
                  )}
                </div>
                <ul className="browse-channels-list">
                  {g.channels.map((c) => (
                    <li key={c.id} className="browse-channels-row">
                      <div className="browse-channels-text">
                        <span className="browse-channels-name">
                          {c.name}
                          {unread[c.id] && !isShown(c) && (
                            <span className="browse-channels-activity">{t("channel.browse.new_activity")}</span>
                          )}
                        </span>
                        {c.description && <span className="muted browse-channels-topic">{c.description}</span>}
                      </div>
                      <Switch
                        label={t("channel.browse.show_channel", { channel: c.name })}
                        checked={isShown(c)}
                        disabled={busy}
                        onChange={(v) => void set([c.id], v)}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}

          <div className="modal-actions">
            {onChangeAnswers && (
              <button type="button" className="btn-secondary" onClick={onChangeAnswers}>
                {t("channel.browse.change_answers")}
              </button>
            )}
            <button type="button" className="btn-primary" onClick={onClose}>
              {t("channel.browse.done")}
            </button>
          </div>
        </div>
      </FocusTrap>
    </div>
  );
}
