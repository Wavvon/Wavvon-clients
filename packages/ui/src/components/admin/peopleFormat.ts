import type { CSSProperties } from "react";
import { safeRoleColor } from "../../utils/roleAppearance";

type T = (key: string, values?: Record<string, unknown>) => string;

const DAY = 86400;

/** "da marzo 2026", "entrato ieri": when someone joined, in the words of the members list. */
export function joinedText(t: T, firstSeenAt: number, language: string, now = Date.now() / 1000): string {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const today = startOfToday.getTime() / 1000;
  if (firstSeenAt >= today) return t("hub.admin.people.members.joined_today");
  if (firstSeenAt >= today - DAY) return t("hub.admin.people.members.joined_yesterday");
  if (now - firstSeenAt < 7 * DAY) return t("hub.admin.people.members.joined_days", { count: Math.floor((now - firstSeenAt) / DAY) });
  const month = new Date(firstSeenAt * 1000).toLocaleDateString(language, { month: "long", year: "numeric" });
  return t("hub.admin.people.members.since", { date: month });
}

/** "1 h", "12 min", "3 g": what is left of a mute. */
export function remainingText(t: T, secs: number): string {
  const minutes = Math.max(1, Math.ceil(secs / 60));
  if (minutes < 60) return t("hub.admin.people.left.minutes", { count: minutes });
  if (secs < DAY) return t("hub.admin.people.left.hours", { count: Math.round(secs / 3600) });
  return t("hub.admin.people.left.days", { count: Math.round(secs / DAY) });
}

/** A badge level's threshold as the crest section words it: "da subito", "dopo 3 mesi". */
export function thresholdText(t: T, rule: string, threshold: number): string {
  if (threshold <= 0) return t("hub.admin.people.crest.from_start");
  if (rule === "messages") return t("hub.admin.people.crest.after_messages", { count: threshold });
  if (rule === "active_days") return t("hub.admin.people.crest.after_active_days", { count: threshold });
  const days = threshold / DAY;
  let span: string;
  if (days >= 360) span = t("hub.admin.people.span.years", { count: Math.round(days / 365) });
  else if (days >= 28) span = t("hub.admin.people.span.months", { count: Math.round(days / 30) });
  else if (days >= 1) span = t("hub.admin.people.span.days", { count: Math.round(days) });
  else span = t("hub.admin.people.span.hours", { count: Math.max(1, Math.round(threshold / 3600)) });
  return t("hub.admin.people.crest.after", { span });
}

/** A role's name as lists show it: the built-in everyone role is "@everyone". */
export function roleName(role: { id: string; name: string }): string {
  return role.id === "builtin-everyone" ? `@${role.name}` : role.name;
}

/** A role's label as a tinted pill, or a neutral one for a role with no colour. */
export function roleChipStyle(color: string | null | undefined): CSSProperties | undefined {
  const c = safeRoleColor(color);
  return c ? { color: c, background: `color-mix(in srgb, ${c} 16%, transparent)` } : undefined;
}
