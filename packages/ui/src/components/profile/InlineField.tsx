import { useRef, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { EditIcon } from "../Icons";
import { AutoGrowTextarea } from "./AutoGrowTextarea";

const AUTO_WIDTH = typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content");

interface Props {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  ariaLabel: string;
  id?: string;
  maxLength?: number;
  multiline?: boolean;
  /** Clean preview: plain text, no editing mark. */
  clean?: boolean;
  style?: CSSProperties;
}

/** A card field that reads as text and edits where it stands, with a pen after it. */
export function InlineField({ value, onChange, placeholder, ariaLabel, id, maxLength, multiline, clean, style }: Props) {
  const { t } = useTranslation();
  const wrap = useRef<HTMLSpanElement>(null);

  if (clean) {
    return value ? <span className="pc-plain" style={{ whiteSpace: "pre-wrap", ...style }}>{value}</span> : null;
  }

  const focus = () => wrap.current?.querySelector<HTMLElement>("input, textarea")?.focus();
  return (
    <span ref={wrap} className={`pc-inline${multiline ? " pc-multiline" : ""}`}>
      {multiline ? (
        <AutoGrowTextarea
          id={id}
          value={value}
          maxLength={maxLength}
          onChange={onChange}
          placeholder={placeholder}
          ariaLabel={ariaLabel}
          minHeight={22}
          style={{ fontSize: "inherit", ...style }}
        />
      ) : (
        <input
          id={id}
          type="text"
          className="profile-inline-input"
          value={value}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          style={{ ...(AUTO_WIDTH ? null : { width: `${Math.max(value.length, placeholder.length, 3) + 1}ch` }), ...style }}
        />
      )}
      <button type="button" className="pc-pen" onClick={focus} tabIndex={-1} aria-label={t("settings.profile.card.edit")} title={t("settings.profile.card.edit")}>
        <EditIcon size={12} />
      </button>
    </span>
  );
}
