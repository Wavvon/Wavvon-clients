import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { SavedWidget } from "./widgetModel";
import { WIDGET_NAME_MAX } from "./widgetModel";
import { WidgetRowMenu } from "./WidgetRowMenu";

interface Props {
  widgets: SavedWidget[];
  renamingId: string | null;
  copiedId: string | null;
  emptyText: string;
  onEdit: (w: SavedWidget) => void;
  onCopy: (w: SavedWidget) => void;
  onDuplicate: (w: SavedWidget) => void;
  onStartRename: (id: string) => void;
  onRename: (w: SavedWidget, name: string) => void;
  onStopRename: () => void;
  onDelete: (w: SavedWidget) => void;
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
  const { t } = useTranslation();
  return (
    <div className="wg-list">
      {p.widgets.length > 0 && <div className="wg-list-head" aria-hidden="true">
        <span className="wg-th-spacer" />
        <span className="wg-col-name">{t("hub.admin.widgets.col_name")}</span>
        <span className="wg-col-content">{t("hub.admin.widgets.col_content")}</span>
        <span className="wg-col-actions" />
      </div>}
      <div className="wg-list-body">
        {p.widgets.length === 0 && (
          <div className="wg-empty">
            <p>{p.emptyText}</p>
          </div>
        )}
        {p.widgets.map((w) => {
          const content = [t(MODE_LABEL[w.mode]), t(THEME_LABEL[w.theme])].join(" · ");
          return (
            <div key={w.id} className="wg-row" onClick={() => p.onEdit(w)}>
              <span className={`wg-th wg-th-${w.theme}`} aria-hidden="true" />
              <span className="wg-col-name wg-name">
                {p.renamingId === w.id
                  ? <RenameInput widget={w} onRename={(n) => p.onRename(w, n)} onStop={p.onStopRename} />
                  : <button type="button" className="wg-name-button" onClick={(e) => { e.stopPropagation(); p.onEdit(w); }}>{w.name}</button>}
                {w.note && <span className="wg-row-note">{w.note}</span>}
              </span>
              <span className="wg-col-content wg-muted">{content}</span>
              <span className="wg-col-actions" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="btn-small" onClick={() => p.onCopy(w)}>
                  {p.copiedId === w.id ? t("modal.copied") : t("hub.admin.widgets.copy_code")}
                </button>
                <WidgetRowMenu
                  onEdit={() => p.onEdit(w)}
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
