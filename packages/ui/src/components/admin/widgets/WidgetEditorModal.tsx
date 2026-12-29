import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InviteInfo } from "../../../types";
import { useCloseOnEscape } from "../../../hooks/useCloseOnEscape";
import { useConfirm } from "../../ConfirmDialog";
import { FocusTrap } from "../../FocusTrap";
import { CloseIcon } from "../../Icons";
import { useCopy } from "../useCopy";
import { WidgetLookBar } from "./WidgetLookBar";
import { ButtonEditor, HeaderEditor, PartMove, WhoEditor } from "./WidgetPartEditors";
import type { VoiceRoom } from "./WidgetPartEditors";
import { WidgetPreview } from "./WidgetPreview";
import { WidgetSidePanel } from "./WidgetSidePanel";
import { changeCount, dropPart, forHub, previewDocument, widgetEmbedCode } from "./widgetModel";
import type { PartId, SavedWidget, WidgetActions, WidgetInput } from "./widgetModel";
import { errorText, hubErrorText } from "../../../utils/hubErrorText";

const PREVIEW_DEBOUNCE_MS = 300;
/** Room left around the fitted preview, so its shadow and pens are not clipped. */
const FIT_MARGIN = 24;

interface Props {
  hubUrl: string;
  actions: WidgetActions;
  /** The widget being edited; null for a new one, created on Save. */
  saved: SavedWidget | null;
  /** Where the draft starts: the saved widget's fields, or a new widget's. */
  initial: WidgetInput;
  invites: InviteInfo[];
  onCreateInvite?: () => Promise<InviteInfo | void>;
  voiceRooms: VoiceRoom[];
  onSaved: (widget: SavedWidget) => void;
  onClose: () => void;
}

function message(e: unknown): string {
  return errorText(e);
}

/** One widget edited against the page the hub would serve for it, in a dialog
 *  large enough for a big widget; the preview is scaled down to fit, never up. */
export function WidgetEditorModal({ hubUrl, actions, saved, initial, invites, onCreateInvite, voiceRooms, onSaved, onClose }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [copied, copy] = useCopy();
  const [draft, setDraft] = useState<WidgetInput>(initial);
  const [openPart, setOpenPart] = useState<PartId | null>(null);
  const [doc, setDoc] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [realSize, setRealSize] = useState(false);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const layoutReason = actions.layout ? undefined : t("hub.admin.widgets.layout_unsupported");
  const base = saved ?? initial;
  const count = changeCount(draft, base);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      actions.preview(forHub(draft, actions.layout)).then(
        (html) => { if (!stale) { setDoc(previewDocument(html, hubUrl)); setPreviewError(null); } },
        (e) => { if (!stale) setPreviewError(message(e)); },
      );
    }, PREVIEW_DEBOUNCE_MS);
    return () => { stale = true; clearTimeout(timer); };
  }, [actions, draft, hubUrl]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const read = () => setRoom({ w: el.clientWidth, h: el.clientHeight });
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = room
    ? Math.min(1, (room.w - 2 * FIT_MARGIN) / draft.width, (room.h - 2 * FIT_MARGIN) / draft.height)
    : 1;
  const fitScale = Math.max(0.1, fit);
  const scale = realSize ? 1 : fitScale;
  const shrunk = fitScale < 1;

  const patch = useCallback((p: Partial<WidgetInput>) => setDraft((d) => ({ ...d, ...p })), []);

  const requestClose = () => {
    if (saving) return;
    if (count === 0) { onClose(); return; }
    void confirm({
      title: t("hub.admin.widgets.discard_title", { name: base.name }),
      body: t("hub.admin.widgets.discard_body"),
      confirmLabel: t("hub.admin.widgets.discard_confirm"),
      danger: true,
    }).then((ok) => { if (ok && live.current) onClose(); });
  };
  useCloseOnEscape(requestClose);

  const save = () => {
    setSaving(true);
    setError(null);
    const input = forHub(draft, actions.layout);
    (saved ? actions.update(saved.id, input) : actions.create(input)).then(
      (next) => { if (live.current) onSaved(next); },
      (e) => { if (live.current) setError(message(e)); },
    ).finally(() => { if (live.current) setSaving(false); });
  };

  const editor = (part: PartId) => {
    const body = part === "header"
      ? <HeaderEditor draft={draft} onChange={patch} layoutReason={layoutReason} />
      : part === "who"
        ? <WhoEditor draft={draft} onChange={patch} rooms={voiceRooms} layoutReason={layoutReason} />
        : <ButtonEditor draft={draft} onChange={patch} invites={invites} onCreateInvite={onCreateInvite} />;
    return (
      <div className="wg-editor">
        {body}
        <PartMove part={part} draft={draft} onChange={patch} layoutReason={layoutReason} />
      </div>
    );
  };

  const title = saved ? t("hub.admin.widgets.edit_title", { name: saved.name }) : t("hub.admin.widgets.new_title");
  const code = saved ? widgetEmbedCode(hubUrl, saved) : null;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <FocusTrap>
        <div className="wg-modal" onClick={(e) => e.stopPropagation()}>
          <div className="wg-modal-head">
            <h3>{title}</h3>
            <button type="button" className="btn-ghost" aria-label={t("modal.close")} onClick={requestClose}>
              <CloseIcon />
            </button>
          </div>
          <div className="wg-modal-body">
            <div className="wg-modal-main">
              <div className={`wg-area${realSize ? " real" : ""}`} ref={area}>
                <WidgetPreview
                  doc={doc}
                  width={draft.width}
                  height={draft.height}
                  scale={scale}
                  order={draft.order}
                  open={openPart}
                  onToggle={setOpenPart}
                  editor={editor}
                  onDrop={actions.layout ? (part, onto) => patch({ order: dropPart(draft.order, part, onto) }) : undefined}
                />
              </div>
              <div className="wg-scale-row">
                <span className="wg-note" role="status">
                  {t("hub.admin.widgets.scale", { percent: Math.round(scale * 100) })}
                </span>
                <button
                  type="button"
                  className="btn-small"
                  aria-pressed={realSize}
                  disabled={!shrunk}
                  title={shrunk ? undefined : t("hub.admin.widgets.scale_fits")}
                  onClick={() => setRealSize((r) => !r)}
                >
                  {realSize ? t("hub.admin.widgets.scale_fit") : t("hub.admin.widgets.scale_real")}
                </button>
                {actions.layout && <span className="wg-note">{t("hub.admin.widgets.drag_hint")}</span>}
              </div>
              {previewError && <p role="alert" className="error-text">{hubErrorText(previewError)}</p>}
              <WidgetLookBar draft={draft} layoutReason={layoutReason} onChange={patch} />
            </div>
            <WidgetSidePanel
              name={draft.name}
              note={draft.note}
              code={code}
              copied={copied === "code"}
              noteReason={layoutReason}
              onName={(name) => patch({ name })}
              onNote={(note) => patch({ note })}
              onCopy={() => { if (code) copy("code", code); }}
            />
          </div>
          {error && <p role="alert" className="error-text">{hubErrorText(error)}</p>}
          <div className="wg-modal-foot">
            <span className="wg-note" role="status">
              {count > 0 ? t("hub.admin.widgets.changes", { count, name: base.name }) : ""}
            </span>
            <button type="button" className="btn-secondary" disabled={saving} onClick={requestClose}>{t("settings.draft.cancel")}</button>
            <button
              type="button"
              className="btn-primary"
              disabled={saving || draft.name.trim() === "" || (saved !== null && count === 0)}
              onClick={save}
            >
              {saving ? t("settings.draft.saving") : t("settings.draft.save")}
            </button>
          </div>
        </div>
      </FocusTrap>
      {dialog}
    </div>
  );
}
