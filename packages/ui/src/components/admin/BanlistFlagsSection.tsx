import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDate, formatPubkey, formatRelative } from "@wavvon/core";
import { SettingRow } from "../SettingRow";
import type { BanlistFlag } from "../../types";

export interface BanlistFlagsActions {
  listFlags: (status: "pending", cursor?: string) => Promise<BanlistFlag[]>;
  dismissFlag: (id: string) => Promise<void>;
  hubName?: (pubkey: string) => string | undefined;
  /** Display name when the subject is on the roster. */
  memberName?: (pubkey: string) => string | undefined;
}

/** Members a soft-flag ban-list source lists, raised by the hub as moderation
 *  items. Dismissing marks one seen; nothing happens to the member. */
export function BanlistFlagsSection({ actions }: { actions: BanlistFlagsActions }) {
  const { t } = useTranslation();
  const [flags, setFlags] = useState<BanlistFlag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    actions
      .listFlags("pending")
      .then((rows) => { if (!cancelled) setFlags(rows); })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function dismiss(id: string) {
    try {
      await actions.dismissFlag(id);
      setFlags((fs) => fs.filter((f) => f.id !== id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <SettingRow
      title={t("hub.admin.banlist_flags.title")}
      state={loading ? t("hub.admin.reports.loading") : flags.length === 0 ? t("hub.admin.banlist_flags.empty") : t("hub.admin.banlist_flags.waiting", { count: flags.length })}
      attention={flags.length > 0}
      meta={flags.length > 0 ? String(flags.length) : undefined}
      open={open}
      onToggle={() => setOpen((v) => !v)}
    >
      <p className="muted">{t("hub.admin.banlist_flags.hint")}</p>
      {error && <p className="error-text">{error}</p>}
      {!loading && flags.length === 0 && <p className="muted">{t("hub.admin.banlist_flags.empty")}</p>}
      {flags.length > 0 && (
        <table className="members-table">
          <thead>
            <tr>
              <th>{t("hub.admin.banlist_flags.col.member")}</th>
              <th>{t("hub.admin.banlist_flags.col.source")}</th>
              <th>{t("hub.admin.banlist_flags.col.reason")}</th>
              <th>{t("hub.admin.banlist_flags.col.listed")}</th>
              <th>{t("hub.admin.reports.col.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {flags.map((f) => (
              <tr key={f.id}>
                <td>
                  <div>{actions.memberName?.(f.subject_pubkey)}</div>
                  <span className="member-pk" title={f.subject_pubkey}>{formatPubkey(f.subject_pubkey)}</span>
                </td>
                <td title={f.source_hub_pubkey}>{actions.hubName?.(f.source_hub_pubkey) ?? formatPubkey(f.source_hub_pubkey)}</td>
                <td>{f.reason?.trim() || t("user.ctx.history_no_reason")}</td>
                <td title={formatRelative(f.raised_at)}>{formatDate(f.listed_at)}</td>
                <td>
                  <button className="btn-small btn-secondary" onClick={() => void dismiss(f.id)}>
                    {t("hub.admin.reports.dismiss")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </SettingRow>
  );
}
