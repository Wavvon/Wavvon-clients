import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MoreIcon } from "../../Icons";

interface Props {
  onEdit: () => void;
  onDuplicate: () => void;
  onRename: () => void;
  onDelete: () => void;
}

export function WidgetRowMenu({ onEdit, onDuplicate, onRename, onDelete }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    const close = () => setOpen(false);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  const item = (label: string, run: () => void, danger?: boolean) => (
    <li role="none">
      <button type="button" role="menuitem" className={danger ? "danger" : undefined} onClick={() => { setOpen(false); run(); }}>{label}</button>
    </li>
  );

  return (
    <div className="st-menu" ref={ref}>
      <button type="button" className="wg-more" aria-label={t("hub.admin.widgets.more")} aria-haspopup="menu" aria-expanded={open} onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setPos({ top: r.bottom + 4, right: window.innerWidth - r.right });
        setOpen((v) => !v);
      }}><MoreIcon /></button>
      {open && (
        <ul className="st-menu-list wg-menu" style={pos ? { top: pos.top, right: pos.right } : undefined} role="menu" aria-label={t("hub.admin.widgets.more")}>
          {item(t("hub.admin.widgets.edit"), onEdit)}
          {item(t("hub.admin.widgets.duplicate"), onDuplicate)}
          {item(t("hub.admin.widgets.rename"), onRename)}
          {item(t("hub.admin.widgets.delete"), onDelete, true)}
        </ul>
      )}
    </div>
  );
}
