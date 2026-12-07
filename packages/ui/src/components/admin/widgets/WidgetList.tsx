import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { SavedWidget, WidgetLang } from "./widgetModel";
import { WIDGET_NAME_MAX } from "./widgetModel";
import { WidgetRowMenu } from "./WidgetRowMenu";

interface Props {
  widgets: SavedWidget[];
  selectedId: string | null;
  renamingId: string | null;
  copiedId: string | null;
  langName: (code: WidgetLang) => string;
  emptyText: string;
  onSelect: (id: string) => void;
  onCopy: (w: SavedWidget) => void;
  onDuplicate: (w: SavedWidget) => void;
  onStartRename: (id: string) => void;
  onRename: (w: SavedWidget, name: string) => void;
  onStopRename: () => void;
  onDelete: (w: SavedWidget) => void;
  onNew?: () => void;
}

const MODE_LABEL = {
  counts: "hub.admin.widgets.summary_counts",
  names: "hub.admin.widgets.summary_names",
  voice: "hub.admin.widgets.summary_voice",
} as const;
const THEME_LABEL = {
  light: "hub.admin.widgets.summary_light",
  dark: "hub.admin.widgets.summary_dark",
  auto: "hub.admin.widgets.summary_auto",
} as const;

export function lastChangeText(updatedAt: number, language: string, today: string, now = new Date()): string {
  const d = new Date(updatedAt * 1000);
  if (d.toDateString() === now.toDateString()) return today;
  const opts: Intl.DateTimeFormatOptions = d.getFullYear() === now.getFullYear()
    ? { day: "numeric", month: "short" }
    : { day: "numeric", month: "short", year: "numeric" };
  return new Intl.DateTimeFormat(language, opts).format(d);
}

function RenameInput({ widget, onRename, onStop }: { widget: SavedWidget; onRename: (name: string) => void; onStop: () => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.select(); }, []);
  const commit = () => {
    const name = (ref.current?.value ?? "").trim();
    if (name && name !== widget.name) onRename(name);
    else onStop();
  };
  return (
    <input
      ref={ref}
      className="wg-rename"
      aria-label={t("hub.admin.widgets.rename")}
      defaultValue={widget.name}
      maxLength={WIDGET_NAME_MAX}
      autoFocus
      onClick={(e) => e.stopPropagation()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") onStop();
      }}
    />
  );
}

export function WidgetList(p: Props) {
  const { t, i18n } = useTranslation();
  const today = t("hub.admin.widgets.today");
  return (
    <div className="wg-list">
      <div className="wg-list-head" aria-hidden="true">
        <span className="wg-th-spacer" />
        <span className="wg-col-name">{t("hub.admin.widgets.col_name")}</span>
        <span className="wg-col-content">{t("hub.admin.widgets.col_content")}</span>
        <span className="wg-col-changed">{t("hub.admin.widgets.col_changed")}</span>
        <span className="wg-col-actions" />
      </div>
      <div className="wg-list-body">
        {p.widgets.length === 0 && (
          <div className="wg-empty">
            <p>{p.emptyText}</p>
            {p.onNew && <button type="button" className="btn-primary btn-small" onClick={p.onNew}>{t("hub.admin.widgets.new")}</button>}
          </div>
        )}
        {p.widgets.map((w) => {
          const selected = w.id === p.selectedId;
          const content = [t(MODE_LABEL[w.mode]), p.langName(w.lang), t(THEME_LABEL[w.theme])].join(" · ");
          return (
            <div
              key={w.id}
              className={`wg-row${selected ? " selected" : ""}`}
              aria-current={selected ? "true" : undefined}
              onClick={() => p.onSelect(w.id)}
            >
              <span className={`wg-th wg-th-${w.theme}`} aria-hidden="true" />
              <span className="wg-col-name wg-name">
                {p.renamingId === w.id
                  ? <RenameInput widget={w} onRename={(n) => p.onRename(w, n)} onStop={p.onStopRename} />
                  : <button type="button" className="wg-name-button" onClick={() => p.onSelect(w.id)}>{w.name}</button>}
              </span>
              <span className="wg-col-content wg-muted">{content}</span>
              <span className="wg-col-changed wg-muted">{lastChangeText(w.updated_at, i18n.language, today)}</span>
              <span className="wg-col-actions" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="btn-small" onClick={() => p.onCopy(w)}>
                  {p.copiedId === w.id ? t("modal.copied") : t("hub.admin.widgets.copy_code")}
                </button>
                <WidgetRowMenu
                  onEdit={() => p.onSelect(w.id)}
                  onDuplicate={() => p.onDuplicate(w)}
                  onRename={() => p.onStartRename(w.id)}
                  onDelete={() => p.onDelete(w)}
                />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
