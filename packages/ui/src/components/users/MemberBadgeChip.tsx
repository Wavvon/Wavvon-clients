import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BadgeSummary } from "../../types";
import type { HubStanding } from "../../utils/hubTrust";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { programLabel } from "../profile/hubBadges";

interface Props {
  badge: BadgeSummary;
  /** The hub that signed it, by the name the viewer knows it by. */
  hubName?: string;
  /** Where that hub stands with the viewer; absent or null when on neither list. */
  standing?: HubStanding | null;
  /** Present when the viewer may mark the hub from here (never on their own card). */
  onMark?: (standing: HubStanding | null) => void;
}

const STATE_LABEL = {
  trusted: "user.profile.badge_hub_trusted",
  distrusted: "user.profile.badge_hub_distrusted",
} as const;

/** One earned badge on a member's card: its icon, its label, and for a
 *  program badge the program that gives it out. Marked by how the viewer
 *  regards the hub that signed it: outlined when trusted, filled when
 *  distrusted, so the two differ without colour too. */
export function MemberBadgeChip({ badge, hubName, standing, onMark }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const program = programLabel(badge);
  useCloseOnEscape(() => setOpen(false), open);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const marked = standing ?? null;
  const style = !marked && badge.color ? { borderColor: badge.color, color: badge.color } : marked && badge.color ? { color: badge.color } : undefined;
  const className = `role-badge${marked ? ` badge-${marked}` : ""}${onMark ? " badge-markable" : ""}`;
  // The state is spoken as words too, so a screen reader hears what the
  // outline or the fill shows.
  const body = (
    <>
      {badge.icon && <span>{badge.icon}</span>} {badge.label}
      {program && <span className="muted"> · {t("user.profile.badge_program", { name: program })}</span>}
      {(hubName || marked) && <span className="sr-only">{[hubName, marked ? t(STATE_LABEL[marked]) : null].filter(Boolean).map((p) => `, ${p}`).join("")}</span>}
    </>
  );

  if (!onMark) {
    return <span className={className} style={style} title={hubName}>{body}</span>;
  }
  const pick = (next: HubStanding | null) => { setOpen(false); onMark(next); };
  return (
    <span className="badge-mark-wrap" ref={wrap}>
      <button
        type="button"
        className={className}
        style={style}
        title={hubName}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {body}
      </button>
      {open && (
        <span className="badge-mark-menu" role="menu" aria-label={t("user.profile.badge_hub_menu", { hub: hubName ?? "" })}>
          <button type="button" role="menuitemradio" aria-checked={marked === "trusted"} onClick={() => pick("trusted")}>
            {t("user.profile.badge_trust")}
          </button>
          <button type="button" role="menuitemradio" aria-checked={marked === "distrusted"} onClick={() => pick("distrusted")}>
            {t("user.profile.badge_distrust")}
          </button>
          <button type="button" role="menuitem" disabled={!marked} onClick={() => pick(null)}>
            {t("user.profile.badge_clear")}
          </button>
        </span>
      )}
    </span>
  );
}
