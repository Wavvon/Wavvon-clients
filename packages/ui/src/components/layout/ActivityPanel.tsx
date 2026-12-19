import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatRelative } from "@wavvon/core";
import { Avatar } from "../Avatar";
import { FocusTrap } from "../FocusTrap";
import type { ActivityItem, ActivityFailure } from "../../utils/activity";
import { filterActivity, type ActivityFilter } from "../../utils/activity";

/** Rows shown before "N more · show". */
const FIRST_PAGE = 20;

/**
 * Every hub's mentions and replies in one list, plus this session's whispers.
 * The hubs keep the notifications; the apps fetch them and pass them in.
 */
export function ActivityPanel({
  items, failures, loading, onOpen, onMarkAllRead, onRetry, onClose, pinned,
}: {
  /** Requests that wait for the user's decision, above the list (a friend's recovery approval). */
  pinned?: React.ReactNode;
  items: ActivityItem[];
  /** Hubs that did not answer: named, with a retry, so a gap is never silent. */
  failures: ActivityFailure[];
  loading: boolean;
  onOpen: (item: ActivityItem) => void;
  onMarkAllRead: () => void;
  onRetry: (hubId: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [unreadOnly, setUnreadOnly] = useState(true);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") onClose(); }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const shown = filterActivity(items, filter, unreadOnly);
  const visible = showAll ? shown : shown.slice(0, FIRST_PAGE);
  const unread = items.filter((i) => i.kind !== "whisper" && !i.read).length;

  function kindLabel(i: ActivityItem): string {
    switch (i.kind) {
      case "mention": return t("activity.kind.mention");
      case "reply": return t("activity.kind.reply");
      case "role": return i.roleName ? `@${i.roleName}` : t("activity.kind.role");
      case "everyone": return t("activity.kind.everyone");
      case "whisper": return i.live ? t("activity.kind.whisper_live") : t("activity.kind.whisper");
    }
  }

  function body(i: ActivityItem) {
    return (
      <>
        <Avatar name={i.senderName} pubkey={i.sender} size={30} />
        <span className="activity-item-main">
          <span className="activity-item-ctx">
            <Avatar src={i.hubIcon ?? undefined} name={i.hubName} pubkey={i.hubId} size={14} />
            <span className="activity-item-where">
              {[i.folderName, i.hubName, i.channelName ? `#${i.channelName}` : null].filter(Boolean).join(" › ")}
            </span>
            <span className="activity-item-time">{formatRelative(Math.floor(i.at / 1000))}</span>
          </span>
          <span className="activity-item-who">
            <b>{i.senderName}</b>
            <span className={`activity-kind ${i.kind}`}>{kindLabel(i)}</span>
          </span>
          {i.replyExcerpt && <span className="activity-item-quote">{i.replyExcerpt}</span>}
          {i.excerpt && <span className="activity-item-excerpt">{i.excerpt}</span>}
        </span>
        {i.kind !== "whisper" && !i.read && <span className="activity-item-dot" aria-label={t("activity.unread")} />}
      </>
    );
  }

  return (
    <div className="hub-drawer-overlay activity-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <FocusTrap>
        <section className="activity-panel" role="dialog" aria-modal="true" aria-label={t("activity.title")}>
          <div className="activity-head">
            <div className="hub-drawer-title">
              <span>{t("activity.title")}</span>
              <span className="hub-drawer-sub">{t("activity.subtitle")}</span>
            </div>
            <button type="button" className="activity-mark-all" disabled={unread === 0} onClick={onMarkAllRead}>
              {t("activity.mark_all_read")}
            </button>
          </div>
          <div className="activity-controls">
            <div className="hub-drawer-filters" role="group" aria-label={t("activity.filter")}>
              {(["all", "mentions", "replies"] as ActivityFilter[]).map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f === "all" ? t("activity.filter_all") : f === "mentions" ? t("activity.filter_mentions") : t("activity.filter_replies")}
                </button>
              ))}
            </div>
            <label className="activity-unread-only">
              <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
              {t("activity.unread_only")}
            </label>
          </div>
          <div className="activity-body">
            {pinned && <div className="activity-pinned">{pinned}</div>}
            <h3 className="hub-drawer-heading">
              {unreadOnly ? t("activity.heading_unread", { count: unread }) : t("activity.heading_all")}
            </h3>
            {visible.map((i) =>
              i.kind === "whisper" ? (
                <div key={i.key} className="activity-item">{body(i)}</div>
              ) : (
                <button key={i.key} type="button" className="activity-item" onClick={() => onOpen(i)}>{body(i)}</button>
              ),
            )}
            {shown.length === 0 && !loading && <p className="muted activity-empty">{t("activity.empty")}</p>}
            {loading && <p className="muted activity-empty">{t("activity.loading")}</p>}
            {failures.map((f) => (
              <div key={f.hubId} className="activity-failure">
                <Avatar src={f.hubIcon ?? undefined} name={f.hubName} pubkey={f.hubId} size={14} />
                <span>{t("activity.hub_failed", { hub: f.hubName })}</span>
                <button type="button" className="btn-small" onClick={() => onRetry(f.hubId)}>{t("activity.retry")}</button>
              </div>
            ))}
            {!showAll && shown.length > FIRST_PAGE && (
              <button type="button" className="activity-more" onClick={() => setShowAll(true)}>
                {t("activity.more", { count: shown.length - FIRST_PAGE })}
              </button>
            )}
          </div>
        </section>
      </FocusTrap>
    </div>
  );
}
