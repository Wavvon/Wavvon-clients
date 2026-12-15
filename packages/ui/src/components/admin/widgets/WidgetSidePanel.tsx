import { useTranslation } from "react-i18next";
import { NOTE_MAX, WIDGET_NAME_MAX } from "./widgetModel";

interface Props {
  name: string;
  note: string | null;
  /** Null for a widget not saved yet: it has no address to paste. */
  code: string | null;
  copied: boolean;
  /** Why the note cannot be kept on this hub; absent when it can. */
  noteReason?: string;
  onName: (name: string) => void;
  onNote: (note: string | null) => void;
  onCopy: () => void;
}

export function WidgetSidePanel({ name, note, code, copied, noteReason, onName, onNote, onCopy }: Props) {
  const { t } = useTranslation();
  return (
    <div className="wg-side">
      <label className="wg-label" htmlFor="wg-name">{t("hub.admin.widgets.name")}</label>
      <input id="wg-name" value={name} maxLength={WIDGET_NAME_MAX} onChange={(e) => onName(e.target.value)} />
      <label className="wg-label wg-label-gap" htmlFor="wg-note">{t("hub.admin.widgets.note")}</label>
      <textarea
        id="wg-note"
        rows={3}
        value={note ?? ""}
        maxLength={NOTE_MAX}
        disabled={!!noteReason}
        placeholder={t("hub.admin.widgets.note_placeholder")}
        onChange={(e) => onNote(e.target.value === "" ? null : e.target.value)}
      />
      <span className="wg-note">{noteReason ?? t("hub.admin.widgets.note_hint")}</span>
      <span className="wg-label wg-label-gap">{t("hub.admin.widgets.code")}</span>
      {code === null
        ? <p className="wg-note">{t("hub.admin.widgets.code_after_save")}</p>
        : <>
            <div className="hv-mono wg-code">{code}</div>
            <button type="button" className="btn-small wg-copy" onClick={onCopy}>{copied ? t("modal.copied") : t("modal.copy")}</button>
            <span className="wg-note">{t("hub.admin.widgets.code_note")}</span>
          </>}
    </div>
  );
}
