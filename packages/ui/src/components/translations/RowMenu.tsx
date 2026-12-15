import { useEffect, useRef, useState } from "react";
import { MoreIcon } from "../Icons";

export interface RowMenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
}

/** The ⋯ button of a list row and the short menu under it. */
export function RowMenu({ items, label }: { items: RowMenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const close = () => setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  return (
    <div className="st-menu" ref={ref}>
      <button
        type="button"
        className="wg-more"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPos({ top: r.bottom + 4, right: window.innerWidth - r.right });
          setOpen((v) => !v);
        }}
      ><MoreIcon /></button>
      {open && (
        <ul className="st-menu-list wg-menu" style={pos ? { top: pos.top, right: pos.right } : undefined} role="menu" aria-label={label}>
          {items.map((i) => (
            <li key={i.label} role="none">
              <button type="button" role="menuitem" className={i.danger ? "danger" : undefined} onClick={() => { setOpen(false); i.onSelect(); }}>{i.label}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
