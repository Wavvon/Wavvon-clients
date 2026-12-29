import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDateTime, formatPubkey } from "@wavvon/core";
import type { MemberAdminInfo } from "../../types";
import type { BadgeCatalogueActions } from "./BadgeCatalogueActions";
import { hubErrorText } from "../../utils/hubErrorText";

interface Row {
  key: string;
  badge: string;
  level: string;
  pubkey: string;
  at: number;
}

/** Every award on the hub, newest first. The hub lists awards per badge, so
 *  this reads them badge by badge. */
export function BadgeAwardsList({ actions, members }: { actions: BadgeCatalogueActions; members: MemberAdminInfo[] }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const defs = await actions.listBadgeDefs();
      const per = await Promise.all(defs.map(async (d) => (await actions.listBadgeAwards(d.id)).map((a) => ({
        key: `${d.id}:${a.subject_pubkey}`,
        badge: d.name,
        level: d.levels.find((l) => l.level === a.level)?.name ?? "",
        pubkey: a.subject_pubkey,
        at: a.awarded_at,
      }))));
      setRows(per.flat().sort((a, b) => b.at - a.at));
    })().catch((e) => setError(String(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const nameOf = (pk: string) => members.find((m) => m.public_key === pk)?.display_name || formatPubkey(pk);

  if (error) return <p className="error-text" role="alert">{hubErrorText(error)}</p>;
  if (!rows) return <p className="muted">{t("hub.admin.certs.loading")}</p>;
  if (rows.length === 0) return <p className="muted">{t("hub.admin.badges.awarded_empty")}</p>;
  return (
    <ul className="badge-list" role="tabpanel">
      {rows.map((r) => (
        <li key={r.key} className="badge-row">
          <span className="badge-row-body">
            <span className="badge-row-name">{nameOf(r.pubkey)}</span>
            <span className="muted badge-row-rule">{r.level ? `${r.badge} · ${r.level}` : r.badge}</span>
          </span>
          <span className="muted">{t("hub.admin.badges.detail.since", { when: formatDateTime(r.at) })}</span>
        </li>
      ))}
    </ul>
  );
}
