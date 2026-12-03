import { useTranslation } from "react-i18next";
import { formatDate, formatDateTime, formatPubkey } from "@wavvon/core";

export interface HistoryMarkEntry {
  source_hub_pubkey: string;
  at: number;
  reason?: string | null;
}

/** "Banned on <hub> on <date>" for a member other hubs have listed; the full
 *  list, with reasons, is the hover text. Advisory, not a verdict. */
export function MemberHistoryMark({ entries, hubName }: {
  entries: HistoryMarkEntry[];
  hubName?: (pubkey: string) => string | undefined;
}) {
  const { t } = useTranslation();
  if (entries.length === 0) return null;
  const nameOf = (pk: string) => hubName?.(pk) ?? formatPubkey(pk);
  const first = entries[0];
  const title = entries
    .map((e) => `${t("hub.admin.history.mark", { hub: nameOf(e.source_hub_pubkey), date: formatDateTime(e.at) })}${e.reason?.trim() ? ` - ${e.reason}` : ""}`)
    .join("\n");
  return (
    <div className="muted member-history-mark" style={{ fontSize: "var(--text-xs)" }} title={title}>
      {t("hub.admin.history.mark", { hub: nameOf(first.source_hub_pubkey), date: formatDate(first.at) })}
      {entries.length > 1 && ` ${t("hub.admin.history.more", { count: entries.length - 1 })}`}
    </div>
  );
}
