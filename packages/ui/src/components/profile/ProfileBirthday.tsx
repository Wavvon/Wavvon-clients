import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { EditIcon } from "../Icons";

// No year is ever stored, so Feb always offers 29.
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
// A leap year, so 02-29 formats.
const date = (m: number, d: number) => new Date(2000, m - 1, d);

interface Props {
  /** MM-DD, or "" for unset. */
  value: string;
  onChange: (value: string) => void;
  clean: boolean;
}

/** "compie gli anni il 14 marzo": the text, and month/day pickers once clicked. */
export function ProfileBirthday({ value, onChange, clean }: Props) {
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [pendingMonth, setPendingMonth] = useState("");
  const root = useRef<HTMLSpanElement>(null);

  const m = /^(\d{2})-(\d{2})$/.exec(value);
  const month = m?.[1] ?? pendingMonth;
  const day = m?.[2] ?? "";
  const monthName = new Intl.DateTimeFormat(i18n.language, { month: "long" });
  const text = m
    ? t("settings.profile.card.birthday", {
        date: new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long" }).format(date(Number(m[1]), Number(m[2]))),
      })
    : "";

  if (clean) return text ? <span>{text}</span> : null;

  function setMonth(mm: string) {
    setPendingMonth(mm);
    const max = DAYS_IN_MONTH[Number(mm) - 1] ?? 31;
    onChange(mm && day && Number(day) <= max ? `${mm}-${day}` : "");
  }

  if (!editing) {
    return (
      <span className="pc-inline">
        <button type="button" className="pc-text-btn" onClick={() => setEditing(true)}>
          {text || <span className="pc-empty">{t("settings.profile.card.birthday_empty")}</span>}
        </button>
        <button type="button" className="pc-pen" tabIndex={-1} aria-label={t("settings.profile.card.edit")} onClick={() => setEditing(true)}>
          <EditIcon size={12} />
        </button>
      </span>
    );
  }

  return (
    <span
      ref={root}
      className="pc-inline"
      onBlur={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node | null)) setEditing(false);
      }}
    >
      <select autoFocus aria-label={t("settings.profile.card.birthday_month")} value={month} onChange={(e) => setMonth(e.target.value)}>
        <option value="">{t("settings.profile.card.birthday_month")}</option>
        {Array.from({ length: 12 }, (_, i) => (
          <option key={i} value={String(i + 1).padStart(2, "0")}>{monthName.format(date(i + 1, 1))}</option>
        ))}
      </select>
      <select
        aria-label={t("settings.profile.card.birthday_day")}
        value={day}
        disabled={!month}
        onChange={(e) => onChange(e.target.value ? `${month}-${e.target.value}` : "")}
      >
        <option value="">{t("settings.profile.card.birthday_day")}</option>
        {month && Array.from({ length: DAYS_IN_MONTH[Number(month) - 1] }, (_, i) => String(i + 1).padStart(2, "0")).map((d) => (
          <option key={d} value={d}>{Number(d)}</option>
        ))}
      </select>
    </span>
  );
}
