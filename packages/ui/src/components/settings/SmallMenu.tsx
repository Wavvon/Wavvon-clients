import { Fragment, useEffect, useRef, useState } from "react";
import { ChevronIcon } from "../Icons";

export interface SmallMenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** A line above this item: the start of another block of the list. */
  separated?: boolean;
}

/** A small button that opens a short list of actions under it. */
export function SmallMenu({ label, items }: { label: string; items: SmallMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="st-menu" ref={ref}>
      <button type="button" className="btn-small" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {label} <ChevronIcon size={10} />
      </button>
      {open && (
        <ul className="st-menu-list" role="menu">
          {items.map((i) => (
            <Fragment key={i.label}>
              {i.separated && <li role="separator" className="st-menu-sep" />}
              <li role="none">
                <button
                  type="button"
                  role="menuitem"
                  className={i.danger ? "danger" : undefined}
                  disabled={i.disabled}
                  onClick={() => { setOpen(false); i.onSelect(); }}
                >
                  {i.label}
                </button>
              </li>
            </Fragment>
          ))}
        </ul>
      )}
    </div>
  );
}
