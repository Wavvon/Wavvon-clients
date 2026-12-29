import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CloseIcon } from "../Icons";
import { WarningTriangle } from "../identity/IdentityRecoveryPage";
import { searchSettings } from "./settingsSearch";
import { SaveNotice } from "./SaveNotice";
import { useCloseGuard } from "./CloseGuard";
import { SubpageProvider, type SettingsSubpage } from "./SettingsSubpage";
import type { DraftState } from "./SettingsDraft";

export interface SettingsMenuItem<TId extends string = string> {
  id: TId;
  /** The menu label and the page title: the same words. */
  label: string;
  /** A number waiting on someone (requests, reports), drawn as a pill. */
  count?: number;
  /** Accessible label for a dot: something here needs the user. */
  attention?: string;
  /** Accessible label for a yellow warning triangle: something here is not set up and it costs the user. */
  warning?: string;
  /** Why the viewer cannot open this page: the entry is drawn greyed, with the
   *  reason as its tooltip, and cannot be selected. It carries no badge, and
   *  the search lists it marked the same way. */
  disabled?: string;
  /** What else the search should find this page by: the titles of the rows
   *  inside it, in the viewer's language. */
  keywords?: string[];
}

export interface SettingsMenuGroup<TId extends string = string> {
  id: string;
  label: string;
  items: SettingsMenuItem<TId>[];
}

interface Props<TId extends string> {
  /** Top of the menu: the title, or the hub's icon and name. */
  header: ReactNode;
  /** In menu order. */
  groups: SettingsMenuGroup<TId>[];
  /** One entry kept at the bottom of the menu, whatever the height. */
  pinned?: SettingsMenuItem<TId>;
  active: TId;
  onSelect: (id: TId) => void;
  renderPage: (id: TId) => ReactNode;
  onClose: () => void;
  /** Whose settings the account-scoped pages show; sits beside the title. */
  accountPicker?: ReactNode;
  /** Pages that apply to this device whatever account is picked; said once at
   *  the top of the page when there is an account picker. */
  deviceWide?: TId[];
  /** Save progress or an error for the whole page, shown in one bar at the
   *  bottom instead of once per section. */
  status?: ReactNode;
  /** Edits not sent yet: one notice for the whole page, and leaving the page
   *  or closing is refused while there are any. */
  draft?: { state: DraftState; refuseLeave: () => boolean };
}

// Settings as one fixed menu on the left and one scrolling page on the right
// (settings redesign, Wavvon-clients#580). Shared by both apps; callers own the
// ids, the grouping and the page bodies, which keep their own <section> root so
// the `.settings-content > section` rhythm still applies.
export function SettingsShell<TId extends string>({
  header, groups, pinned, active, onSelect, renderPage, onClose, accountPicker, deviceWide, status, draft,
}: Props<TId>) {
  const { t } = useTranslation();
  const mainRef = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  const [subpage, setSubpage] = useState<SettingsSubpage | null>(null);
  const all = pinned ? [...groups, { id: "pinned", label: "", items: [pinned] }] : groups;
  const hits = searchSettings(all, query);
  const activeItem = all.flatMap((g) => g.items).find((i) => i.id === active);
  useCloseGuard(draft?.refuseLeave);
  const registerSubpage = useCallback((s: SettingsSubpage | null) => setSubpage(s), []);

  function go(id: TId) {
    setQuery("");
    if (id !== active && draft?.refuseLeave()) return;
    onSelect(id);
  }
  function close() {
    if (!draft?.refuseLeave()) onClose();
  }

  useEffect(() => {
    setSubpage(null);
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [active]);

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [subpage?.title]);

  function item(i: SettingsMenuItem<TId>) {
    const current = i.id === active;
    return (
      <li key={i.id}>
        <button
          type="button"
          className={`settings-menu-item${current ? " active" : ""}`}
          aria-current={current ? "page" : undefined}
          title={i.disabled ?? i.warning ?? i.attention}
          aria-disabled={i.disabled !== undefined || undefined}
          onClick={() => i.disabled === undefined && go(i.id)}
        >
          <span className="settings-menu-label">{i.label}</span>
          {!i.disabled && i.count !== undefined && i.count > 0 && <span className="settings-menu-count">{i.count}</span>}
          {!i.disabled && i.attention && <span className="settings-nav-dot" role="img" aria-label={i.attention} />}
          {!i.disabled && i.warning && <WarningTriangle label={i.warning} />}
        </button>
      </li>
    );
  }

  return (
    <div className="settings-page settings-shell">
      <aside className="settings-menu">
        <div className="settings-menu-header">{header}</div>
        <div className="settings-search">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              const first = hits.find((h) => h.disabled === undefined);
              if (e.key === "Enter" && first) go(first.id);
              if (e.key === "Escape") setQuery("");
            }}
            placeholder={t("settings.menu.search")}
            aria-label={t("settings.search.placeholder")}
          />
        </div>
        <nav className="settings-menu-nav" aria-label={t("settings.search.placeholder")}>
          {query.trim() ? (
            <ul className="settings-search-results" aria-label={t("settings.search.results")}>
              {hits.length === 0 && <li className="muted">{t("settings.search.none")}</li>}
              {hits.map((h) => (
                <li key={h.id}>
                  <button type="button" title={h.disabled} aria-disabled={h.disabled !== undefined || undefined} onClick={() => h.disabled === undefined && go(h.id)}>
                    <span>{h.label}</span>
                    <span className="muted">{h.groupLabel}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            groups.map((g) => (
              <div key={g.id} className="settings-menu-group">
                <div className="settings-menu-group-label">{g.label}</div>
                <ul>{g.items.map(item)}</ul>
              </div>
            ))
          )}
        </nav>
        {pinned && !query.trim() && <ul className="settings-menu-pinned">{item(pinned)}</ul>}
      </aside>

      <div className="settings-main">
        <button type="button" className="settings-close-x" onClick={close} title={t("modal.close")} aria-label={t("modal.close")}>
          <CloseIcon size={13} />
        </button>
        <main ref={mainRef} className="settings-content">
          <SubpageProvider value={registerSubpage}>
            {subpage && (
              <button type="button" className="settings-back" onClick={subpage.onBack}>
                {t("settings.menu.back", { list: activeItem?.label ?? "" })}
              </button>
            )}
            <div className="settings-page-head">
              <h1 className="settings-page-title">{subpage?.title ?? activeItem?.label}</h1>
              {accountPicker}
            </div>
            {accountPicker && deviceWide?.includes(active) && (
              <p className="muted settings-device-note">{t("settings.device_wide")}</p>
            )}
            {renderPage(active)}
            <div className="settings-status-bar" role="status">{status}</div>
          </SubpageProvider>
        </main>
        {draft && (
          <div className="settings-save-dock">
            <SaveNotice state={draft.state} />
          </div>
        )}
      </div>
    </div>
  );
}
