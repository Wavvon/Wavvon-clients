import { createContext, useContext, useEffect, useRef } from "react";

export interface SettingsSubpage {
  /** The second-level page's own title, shown under the "‹ list" link. */
  title: string;
  onBack: () => void;
}

export type RegisterSubpage = (subpage: SettingsSubpage | null) => void;

const SubpageContext = createContext<RegisterSubpage | null>(null);

export const SubpageProvider = SubpageContext.Provider;

/**
 * A page that shows one item of its list (a role, a sticker pack, an alliance,
 * a theme being edited, a new sound) or an expert corner calls this while that
 * view is on screen. The shell then puts "‹ <list>" above the page title, keeps
 * the list's menu entry active, and `onBack` returns to the list. Pass `null`
 * while the list itself is showing.
 */
export function useSettingsSubpage(subpage: SettingsSubpage | null) {
  const register = useContext(SubpageContext);
  const onBack = useRef(subpage?.onBack);
  onBack.current = subpage?.onBack;
  const title = subpage?.title;
  useEffect(() => {
    register?.(title === undefined ? null : { title, onBack: () => onBack.current?.() });
    return () => register?.(null);
  }, [register, title]);
}
