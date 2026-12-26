import { useTranslation } from "react-i18next";
import { HoverSubmenu } from "../HoverSubmenu";
import { askConfirm } from "../ConfirmDialog";

const DAY = 86_400;
const TIMEOUTS = [600, 3_600, DAY];
const BANS = [DAY, 7 * DAY, 30 * DAY];

/** "10 minutes", "1 hour", "7 days", as the language says it. */
function lengthText(seconds: number, language: string): string {
  const [value, unit] = seconds >= DAY ? [seconds / DAY, "day"] : seconds >= 3_600 ? [seconds / 3_600, "hour"] : [seconds / 60, "minute"];
  return new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "long" }).format(value);
}

interface Props {
  name: string;
  /** No longer a member: there is nobody to time out. */
  former: boolean;
  /** Whether the viewer holds a permission on this hub. */
  can: (permission: string) => boolean;
  /** Closes the menu, does it, and says how it went. */
  run: (action: () => Promise<void>, done: string) => void;
  onClose: () => void;
  onTimeout: (seconds: number) => Promise<void>;
  onBan: (seconds: number) => Promise<void>;
}

/** The two entries of a member's menu that ask for how long. */
export function TimedModeration({ name, former, can, run, onClose, onTimeout, onBan }: Props) {
  const { t, i18n } = useTranslation();

  async function banFor(seconds: number, time: string) {
    onClose();
    if (!(await askConfirm({ title: t("message.ctx.ban_for_confirm", { name, time }), confirmLabel: t("message.ctx.ban"), danger: true }))) return;
    run(() => onBan(seconds), t("message.ctx.banned"));
  }

  const entry = (label: string, danger: string, lengths: number[], pick: (seconds: number, time: string) => void) => (
    <HoverSubmenu
      trigger={<button className={`context-menu-item context-menu-submenu-trigger${danger}`}>{label} ▸</button>}
      triggerClassName="context-menu-submenu-wrap"
    >
      {lengths.map((seconds) => {
        const time = lengthText(seconds, i18n.language);
        return <button key={seconds} className={`context-menu-item context-menu-subitem${danger}`} onClick={() => pick(seconds, time)}>{time}</button>;
      })}
    </HoverSubmenu>
  );

  return (
    <>
      {!former && can("moderation.timeout") && entry(t("message.ctx.timeout"), "", TIMEOUTS, (s) => run(() => onTimeout(s), t("message.ctx.timed_out")))}
      {can("moderation.ban.temporary") && entry(t("message.ctx.ban_for"), " danger", BANS, (s, time) => void banFor(s, time))}
    </>
  );
}
