import { useTranslation } from "react-i18next";
import type { BadgeSummary } from "../../types";
import { programLabel } from "../profile/hubBadges";

/** One earned badge on a member's card: its icon, its label, and for a
 *  program badge the program that gives it out. */
export function MemberBadgeChip({ badge }: { badge: BadgeSummary }) {
  const { t } = useTranslation();
  const program = programLabel(badge);
  return (
    <span className="role-badge" style={badge.color ? { borderColor: badge.color, color: badge.color } : undefined}>
      {badge.icon && <span>{badge.icon}</span>} {badge.label}
      {program && <span className="muted"> · {t("user.profile.badge_program", { name: program })}</span>}
    </span>
  );
}
