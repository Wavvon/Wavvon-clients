import { useLayoutEffect, useRef } from "react";

/** Keeps a menu opened at a point inside the window. */
export function useMenuInWindow(x: number, y: number) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.left = `${Math.max(0, Math.min(x, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(0, Math.min(y, window.innerHeight - el.offsetHeight - 8))}px`;
  }, [x, y]);
  return ref;
}
