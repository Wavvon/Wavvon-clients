import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InviteInfo } from "../../../types";
import { useConfirm } from "../../ConfirmDialog";
import { DraftFlashContext, useDraftSection } from "../../settings/SettingsDraft";
import { useCopy } from "../useCopy";
import { WidgetList } from "./WidgetList";
import { WidgetLookBar } from "./WidgetLookBar";
import { ButtonEditor, HeaderEditor, WhoEditor } from "./WidgetPartEditors";
import type { VoiceRoom } from "./WidgetPartEditors";
import { WidgetPreview } from "./WidgetPreview";
import { WidgetSidePanel } from "./WidgetSidePanel";
import { WIDGET_LANGS, changeCount, copyName, matchesQuery, newWidgetInput, previewDocument, toInput, widgetEmbedCode } from "./widgetModel";
import type { PartId, SavedWidget, WidgetActions, WidgetInput, WidgetLang } from "./widgetModel";

const PREVIEW_DEBOUNCE_MS = 300;

interface Props {
  hubUrl: string;
  actions: WidgetActions;
  invites: InviteInfo[];
  onCreateInvite?: () => Promise<InviteInfo | void>;
  voiceRooms: VoiceRoom[];
}

function defaultLang(uiLanguage: string | undefined): WidgetLang {
  const primary = (uiLanguage ?? "").split(/[-_]/)[0].toLowerCase();
  return WIDGET_LANGS.find((l) => l === primary) ?? "en";
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The hub's saved widgets: a list, and one selected widget edited against a live preview. */
export function WidgetsSection({ hubUrl, actions, invites, onCreateInvite, voiceRooms }: Props) {
  const { t, i18n } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [copied, copy] = useCopy();
  const [widgets, setWidgets] = useState<SavedWidget[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<WidgetInput | null>(null);
  const [query, setQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [openPart, setOpenPart] = useState<PartId | null>(null);
  const [doc, setDoc] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const langName = useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try { names = new Intl.DisplayNames([i18n.language], { type: "language" }); } catch { /* the code stands in */ }
    return (code: WidgetLang) => {
      const n = names?.of(code) ?? code;
      return n.charAt(0).toLocaleUpperCase(i18n.language) + n.slice(1);
    };
  }, [i18n.language]);

  const select = useCallback((list: SavedWidget[], id: string | null) => {
    const w = list.find((x) => x.id === id) ?? null;
    setSelectedId(w?.id ?? null);
    setDraft(w ? toInput(w) : null);
    setOpenPart(null);
    setDoc(null);
    setPreviewError(null);
  }, []);

  useEffect(() => {
    let stale = false;
    actions.list().then(
      (list) => { if (!stale) { setWidgets(list); select(list, list[0]?.id ?? null); } },
      (e) => { if (!stale) { setWidgets([]); setError(message(e)); } },
    );
    return () => { stale = true; };
  }, [actions, select]);

  const saved = widgets?.find((w) => w.id === selectedId) ?? null;

  useEffect(() => {
    if (!draft) return;
    let stale = false;
    const timer = setTimeout(() => {
      actions.preview(draft).then(
        (html) => { if (!stale) { setDoc(previewDocument(html, hubUrl)); setPreviewError(null); } },
        (e) => { if (!stale) setPreviewError(message(e)); },
      );
    }, PREVIEW_DEBOUNCE_MS);
    return () => { stale = true; clearTimeout(timer); };
  }, [actions, draft, hubUrl]);

  const run = async (job: () => Promise<void>) => {
    setError(null);
    try { await job(); } catch (e) { if (live.current) setError(message(e)); }
  };

  const add = (input: WidgetInput) => run(async () => {
    const created = await actions.create(input);
    const list = [...(widgets ?? []), created];
    setWidgets(list);
    select(list, created.id);
  });

  const keepDraft = async () => {
    if (!draft || !saved || changeCount(draft, saved) === 0) return true;
    return confirm({
      title: t("hub.admin.widgets.discard_title", { name: saved.name }),
      body: t("hub.admin.widgets.discard_body"),
      confirmLabel: t("hub.admin.widgets.discard_confirm"),
      danger: true,
    });
  };
  const addGuarded = async (input: WidgetInput) => { if (await keepDraft()) await add(input); };

  const patch = (p: Partial<WidgetInput>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const count = draft && saved ? changeCount(draft, saved) : 0;

  useDraftSection(
    "hub-widgets",
    count,
    async () => { if (draft && saved) await actions.update(saved.id, draft); },
    () => { if (saved) setDraft(toInput(saved)); },
    undefined,
    true,
  );
  const flash = useContext(DraftFlashContext);

  const save = () => {
    if (!draft || !saved) return;
    setSaving(true);
    void run(async () => {
      const next = await actions.update(saved.id, draft);
      setWidgets((list) => (list ?? []).map((w) => (w.id === next.id ? next : w)));
      setDraft(toInput(next));
    }).finally(() => { if (live.current) setSaving(false); });
  };

  const rename = (w: SavedWidget, name: string) => {
    setRenamingId(null);
    void run(async () => {
      const next = await actions.update(w.id, { ...toInput(w), name });
      setWidgets((list) => (list ?? []).map((x) => (x.id === next.id ? next : x)));
      if (next.id === selectedId) setDraft((d) => (d ? { ...d, name: next.name } : d));
    });
  };

  const remove = (w: SavedWidget) => {
    void (async () => {
      const ok = await confirm({
        title: t("hub.admin.widgets.delete_title", { name: w.name }),
        body: t("hub.admin.widgets.delete_body"),
        confirmLabel: t("hub.admin.widgets.delete_confirm"),
        danger: true,
      });
      if (!ok) return;
      await run(async () => {
        await actions.remove(w.id);
        const list = (widgets ?? []).filter((x) => x.id !== w.id);
        setWidgets(list);
        if (w.id === selectedId) select(list, list[0]?.id ?? null);
      });
    })();
  };

  const duplicate = (w: SavedWidget) => void addGuarded({ ...toInput(w), name: copyName(w.name, t("hub.admin.widgets.copy_suffix")) });

  const choose = (id: string) => {
    if (id === selectedId || !widgets) return;
    void keepDraft().then((ok) => { if (ok && live.current) select(widgets, id); });
  };

  const editor = (part: PartId) => {
    if (!draft) return null;
    if (part === "header") return <HeaderEditor draft={draft} onChange={patch} />;
    if (part === "who") return <WhoEditor draft={draft} onChange={patch} rooms={voiceRooms} />;
    return <ButtonEditor draft={draft} onChange={patch} invites={invites} onCreateInvite={onCreateInvite} />;
  };
  const shown = (widgets ?? []).filter((w) => matchesQuery(w, query));
  const total = widgets?.length ?? 0;
  const emptyText = total === 0 ? t("hub.admin.widgets.empty") : t("hub.admin.widgets.no_match");

  return (
    <div className="vs-group wg">
      <div className="wg-top">
        <h2 className="vs-group-title">{t("hub.admin.widgets.heading", { count: total })}</h2>
        <span className="wg-grow" />
        <input
          type="search"
          className="wg-search"
          aria-label={t("hub.admin.widgets.search")}
          placeholder={t("hub.admin.widgets.search_placeholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" className="btn-primary btn-small" onClick={() => void addGuarded(newWidgetInput(t("hub.admin.widgets.new_name"), defaultLang(i18n.language)))}>
          {t("hub.admin.widgets.new")}
        </button>
      </div>
      {error && <p role="alert" className="error-text">{error}</p>}
      <WidgetList
        widgets={shown}
        selectedId={selectedId}
        renamingId={renamingId}
        copiedId={copied?.startsWith("row:") ? copied.slice(4) : null}
        langName={langName}
        emptyText={emptyText}
        onSelect={choose}
        onCopy={(w) => copy(`row:${w.id}`, widgetEmbedCode(hubUrl, w))}
        onDuplicate={duplicate}
        onStartRename={setRenamingId}
        onRename={rename}
        onStopRename={() => setRenamingId(null)}
        onDelete={remove}
        onNew={total === 0 ? () => void addGuarded(newWidgetInput(t("hub.admin.widgets.new_name"), defaultLang(i18n.language))) : undefined}
      />
      {draft && saved && (
        <>
          <div className="wg-work">
            <div className="wg-preview-panel">
              <div className="wg-caption">{t("hub.admin.widgets.preview_caption", { name: saved.name })}</div>
              <WidgetPreview
                doc={doc}
                width={draft.width}
                height={draft.height}
                open={openPart}
                onToggle={setOpenPart}
                editor={editor}
              />
              {previewError && <p role="alert" className="error-text">{previewError}</p>}
              <WidgetLookBar draft={draft} langName={langName} onChange={patch} />
            </div>
            <WidgetSidePanel
              name={draft.name}
              code={widgetEmbedCode(hubUrl, saved)}
              copied={copied === "code"}
              onName={(name) => patch({ name })}
              onCopy={() => copy("code", widgetEmbedCode(hubUrl, saved))}
            />
          </div>
          {count > 0 && (
            <div key={flash} className={`settings-save-notice wg-savebar${flash ? " flash" : ""}`} role="region" aria-label={t("settings.draft.unsaved")}>
              <span className="settings-save-notice-text" role="status">{flash ? `${t("hub.admin.widgets.changes", { count, name: saved.name })} · ${t("settings.draft.leave")}` : t("hub.admin.widgets.changes", { count, name: saved.name })}</span>
              <button type="button" className="settings-save-notice-cancel" disabled={saving} onClick={() => setDraft(toInput(saved))}>{t("settings.draft.cancel")}</button>
              <button type="button" className="btn-primary btn-small" disabled={saving || draft.name.trim() === ""} onClick={save}>
                {saving ? t("settings.draft.saving") : t("settings.draft.save")}
              </button>
            </div>
          )}
        </>
      )}
      {dialog}
    </div>
  );
}
