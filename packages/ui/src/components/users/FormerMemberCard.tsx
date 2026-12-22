import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDateTime, formatPubkey } from "@wavvon/core";
import type { MemberExit } from "../../types";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

interface Props {
  pubkey: string;
  displayName: string | null;
  exit?: MemberExit;
  memberName?: (pubkey: string) => string | null;
  onUnban?: (pubkey: string) => Promise<void>;
}

/** Deliberately bare: no avatar, bio, status or Message action. The same for
 *  every former member, whatever the cause; only a moderator sees `exit`. */
export function FormerMemberCard({ pubkey, displayName, exit, memberName, onUnban }: Props) {
  const { t } = useTranslation();
  const [unbanned, setUnbanned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function unban() {
    if (!onUnban) return;
    setBusy(true);
    setError(null);
    try {
      await onUnban(pubkey);
      setUnbanned(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const by = exit?.by ? (memberName?.(exit.by) || formatPubkey(exit.by)) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 24 }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: "var(--text-md)" }}>
          {displayName ?? <span className="muted">{t("profile.no_display_name")}</span>}
        </div>
        <div className="muted" style={{ fontFamily: "monospace", fontSize: "var(--text-sm)" }}>
          {formatPubkey(pubkey)}
        </div>
      </div>
      <div className="muted" style={{ fontSize: "var(--text-sm)" }}>{t("member.former.notice")}</div>
      {exit && (
        <div>
          <div className="profile-section-label">{t("member.former.mod.title")}</div>
          <div style={{ fontSize: "var(--text-sm)", display: "flex", flexDirection: "column", gap: 2 }}>
            <span>{t(`member.former.mod.kind.${exit.kind}`)} · {formatDateTime(exit.at)}</span>
            {by && <span>{t("member.former.mod.by", { name: by })}</span>}
            {exit.reason && <span>{t("member.former.mod.reason", { reason: exit.reason })}</span>}
          </div>
          {exit.kind === "banned" && onUnban && (
            unbanned ? (
              <p className="muted" style={{ fontSize: "var(--text-sm)" }}>{t("member.former.mod.unbanned")}</p>
            ) : (
              <button className="btn-secondary btn-small" style={{ marginTop: 8 }} disabled={busy} onClick={() => void unban()}>
                {t("member.former.mod.unban")}
              </button>
            )
          )}
          {error && <p style={{ color: "var(--danger)", fontSize: "var(--text-sm)" }}>{hubErrorText(error)}</p>}
        </div>
      )}
    </div>
  );
}
