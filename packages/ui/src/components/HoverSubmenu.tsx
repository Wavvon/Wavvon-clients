import React, { useRef, useState } from "react";

interface Props {
  trigger: React.ReactNode;
  children: React.ReactNode;
  triggerClassName?: string;
}

export function HoverSubmenu({ trigger, children, triggerClassName }: Props) {
  const groupRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<React.CSSProperties>({});

  // Placed on the screen, not in the menu: a menu that scrolls would cut it off.
  function handleMouseEnter() {
    if (!groupRef.current || !itemsRef.current) return;
    const rect = groupRef.current.getBoundingClientRect();
    // Shown by :hover already, so it can be measured.
    const { offsetWidth: submenuWidth, offsetHeight: height } = itemsRef.current;
    // Lifted by what would fall below the window, never above its top.
    const top = Math.max(0, Math.min(rect.top, window.innerHeight - height - 8));
    if (rect.right + submenuWidth <= window.innerWidth) setAt({ top, left: rect.right });
    else if (rect.left >= submenuWidth) setAt({ top, right: window.innerWidth - rect.left });
    else setAt({ top: rect.bottom, left: rect.left });
  }

  return (
    <div
      ref={groupRef}
      className={`hover-submenu-group ${triggerClassName ?? ""}`}
      onMouseEnter={handleMouseEnter}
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
