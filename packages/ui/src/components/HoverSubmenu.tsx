import React, { useLayoutEffect, useRef, useState } from "react";

interface Props {
  trigger: React.ReactNode;
  children: React.ReactNode;
  triggerClassName?: string;
}

export function HoverSubmenu({ trigger, children, triggerClassName }: Props) {
  const groupRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<React.CSSProperties>({});
  // Opened by the keyboard. CSS alone would close it in the instant the focus
  // goes from the trigger to an entry, and the entry would lose it.
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => { if (open) place(); }, [open]);

  // Placed on the screen, not in the menu: a menu that scrolls would cut it off.
  function place() {
    if (!groupRef.current || !itemsRef.current) return;
    const rect = groupRef.current.getBoundingClientRect();
    // Shown already, so it can be measured.
    const { offsetWidth: submenuWidth, offsetHeight: height } = itemsRef.current;
    // Lifted by what would fall below the window, never above its top.
    const top = Math.max(0, Math.min(rect.top, window.innerHeight - height - 8));
    if (rect.right + submenuWidth <= window.innerWidth) setAt({ top, left: rect.right });
    else if (rect.left >= submenuWidth) setAt({ top, right: window.innerWidth - rect.left });
    // No room on either side: over the menu, whole.
    else setAt({ top: Math.max(0, Math.min(rect.bottom, window.innerHeight - height - 8)), left: Math.max(0, Math.min(rect.left, window.innerWidth - submenuWidth - 8)) });
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    const items = [...(itemsRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    let to: HTMLElement | null | undefined;
    if (at < 0) {
      if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") to = items[0];
    } else if (e.key === "ArrowLeft") to = groupRef.current?.querySelector<HTMLElement>(".hover-submenu-trigger button");
    else if (e.key === "ArrowDown") to = items[(at + 1) % items.length];
    else if (e.key === "ArrowUp") to = items[(at + items.length - 1) % items.length];
    if (!to) return;
    e.preventDefault();
    to.focus();
  }

  return (
    <div
      ref={groupRef}
      className={`hover-submenu-group${open ? " open" : ""} ${triggerClassName ?? ""}`}
      onMouseEnter={place}
      onFocus={(e) => { if (e.target.matches(":focus-visible")) setOpen(true); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={handleKeyDown}
    >
      <div className="hover-submenu-trigger">{trigger}</div>
      <div
        className="hover-submenu-items"
        ref={itemsRef}
        style={at}
      >
        {children}
      </div>
    </div>
  );
}
