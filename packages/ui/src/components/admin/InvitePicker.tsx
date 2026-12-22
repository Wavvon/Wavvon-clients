import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InviteInfo } from "../../types";
import { ChevronIcon } from "../Icons";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

interface Props {
  label: string;
  invites: InviteInfo[];
  /** The chosen code, or null for none. */
  value: string | null;
  onChange: (code: string | null) => void;
  /** "+ Crea un link per …": makes a link with no limit and picks it. Absent hides it. */
  createLabel?: string;
  onCreate?: () => Promise<InviteInfo | void>;
}

/** When an invite runs out, in the words the picker shows after its code. */
export function inviteLimitText(inv: InviteInfo, t: (k: string, o?: Record<string, unknown>) => string, nowSecs = Date.now() / 1000): string {
  if (inv.expires_at !== null) {
    const left = Math.max(0, inv.expires_at - nowSecs);
    return left >= 86400
      ? t("hub.admin.visibility.invite_expires_days", { count: Math.round(left / 86400) })
      : t("hub.admin.visibility.invite_expires_hours", { count: Math.max(1, Math.round(left / 3600)) });
  }
  if (inv.max_uses !== null) return t("hub.admin.visibility.invite_uses_left", { count: Math.max(0, inv.max_uses - inv.uses) });
  return t("hub.admin.visibility.invite_unlimited");
}

/** Bearer links someone could still use: not bound to one identity, not expired, not used up. */
export function usableInvites(invites: InviteInfo[], nowSecs = Date.now() / 1000): InviteInfo[] {
  return invites.filter(
    (i) => !i.bound_pubkey && (i.expires_at === null || i.expires_at > nowSecs) && (i.max_uses === null || i.uses < i.max_uses),
  );
}

/** A menu of the hub's invite links, as Visibilità draws it: each link with how long it lasts. */
export function InvitePicker({ label, invites, value, onChange, createLabel, onCreate }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const usable = usableInvites(invites);
  const known = invites.find((i) => i.code === value);
  // A chosen code the hub no longer lists stays visible, so the choice is not silently lost.
  const items = value && !usable.some((i) => i.code === value) ? [...(known ? [known] : []), ...usable] : usable;

  async function create() {
    if (!onCreate) return;
    setBusy(true);
    setError(null);
    try {
      const inv = await onCreate();
      if (inv) onChange(inv.code);
      setOpen(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="st-menu invite-picker" ref={ref}>
      <button type="button" className="invite-picker-button" aria-label={label} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{value ?? t("hub.admin.visibility.invite_none")}</span>
        <ChevronIcon size={10} />
      </button>
      {open && (
        <ul className="st-menu-list invite-picker-list" role="listbox" aria-label={label}>
          {value && !known && (
            <li role="none"><button type="button" role="option" aria-selected className="on" onClick={() => setOpen(false)}>✓ {value}</button></li>
          )}
          {items.map((inv) => (
            <li key={inv.code} role="none">
              <button
                type="button"
                role="option"
                aria-selected={inv.code === value}
                className={inv.code === value ? "on" : undefined}
                onClick={() => { onChange(inv.code); setOpen(false); }}
              >
                {inv.code === value && "✓ "}{inv.code} <span className="muted">· {inviteLimitText(inv, t)}</span>
              </button>
            </li>
          ))}
          <li role="separator" className="invite-picker-sep" />
          {createLabel && onCreate && (
            <li role="none"><button type="button" className="invite-picker-create" disabled={busy} onClick={() => void create()}>{createLabel}</button></li>
          )}
          <li role="none">
            <button type="button" role="option" aria-selected={value === null} className="muted" onClick={() => { onChange(null); setOpen(false); }}>
              {t("hub.admin.visibility.invite_none")}
            </button>
          </li>
          {error && <li role="alert" className="error-text invite-picker-error">{hubErrorText(error)}</li>}
        </ul>
      )}
    </div>
  );
}
