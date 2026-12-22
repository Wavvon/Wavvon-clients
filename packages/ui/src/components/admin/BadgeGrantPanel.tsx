import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import type { BadgeDef, MemberAdminInfo } from "../../types";
import type { BadgeCatalogueActions } from "./BadgeCatalogueActions";
import { hubErrorText } from "../../utils/hubErrorText";

interface Props {
  def: BadgeDef;
  members: MemberAdminInfo[];
  actions: Pick<BadgeCatalogueActions, "listBadgeAwards" | "grantBadgeDef">;
  onDone: () => void;
}

/** Giving a hand badge to several members at once, at one of its levels. Immediate. */
export function BadgeGrantPanel({ def, members, actions, onDone }: Props) {
  const { t } = useTranslation();
  const [held, setHeld] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [level, setLevel] = useState(def.levels[0]?.level ?? 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    actions.listBadgeAwards(def.id).then((a) => setHeld(new Set(a.map((x) => x.subject_pubkey)))).catch(() => {});
  }, [actions, def.id]);

  const q = filter.trim().toLowerCase();
  const candidates = members.filter(
    (m) => !held.has(m.public_key) && (!q || (m.display_name ?? "").toLowerCase().includes(q) || m.public_key.startsWith(q)),
  );
  const toggle = (pk: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(pk)) next.add(pk);
      return next;
    });

  async function grant() {
    setBusy(true);
    setError(null);
    try {
      await actions.grantBadgeDef(def.id, [...picked], def.levels.length > 1 ? level : undefined);
      onDone();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="badge-grant">
      <input
        type="search"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={t("hub.admin.badges.detail.grant_filter")}
        aria-label={t("hub.admin.badges.detail.grant_filter")}
      />
      <ul className="badge-candidates">
        {candidates.map((m) => (
          <li key={m.public_key}>
            <label>
              <input type="checkbox" checked={picked.has(m.public_key)} onChange={() => toggle(m.public_key)} />{" "}
              {m.display_name || formatPubkey(m.public_key)}
            </label>
          </li>
        ))}
      </ul>
      <div className="st-row-detail">
        {def.levels.length > 1 && (
          <select aria-label={t("hub.admin.badges.detail.level")} value={level} onChange={(e) => setLevel(Number(e.target.value))}>
            {def.levels.map((l) => <option key={l.level} value={l.level}>{l.name}</option>)}
          </select>
        )}
        <button type="button" className="btn-primary btn-small" disabled={picked.size === 0 || busy} onClick={() => void grant()}>
          {t("hub.admin.badges.detail.grant_n", { count: picked.size })}
        </button>
      </div>
      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
    </div>
  );
}
