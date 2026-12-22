import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InviteInfo } from "../../../types";
import { useConfirm } from "../../ConfirmDialog";
import { useCopy } from "../useCopy";
import { WidgetEditorModal } from "./WidgetEditorModal";
import { WidgetList } from "./WidgetList";
import type { VoiceRoom } from "./WidgetPartEditors";
import { copyName, forHub, matchesQuery, newWidgetInput, toInput, widgetEmbedCode } from "./widgetModel";
import type { SavedWidget, WidgetActions, WidgetInput } from "./widgetModel";
import { errorText, hubErrorText } from "../../../utils/hubErrorText";

interface Props {
  hubUrl: string;
  actions: WidgetActions;
  invites: InviteInfo[];
  onCreateInvite?: () => Promise<InviteInfo | void>;
  voiceRooms: VoiceRoom[];
}

function message(e: unknown): string {
  return errorText(e);
}

/** What the editor dialog is open on: a saved widget, or a new one not created yet. */
interface Editing {
  saved: SavedWidget | null;
  initial: WidgetInput;
}

/** The hub's saved widgets. The page holds the list; a widget is edited in its own dialog. */
export function WidgetsSection({ hubUrl, actions, invites, onCreateInvite, voiceRooms }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [copied, copy] = useCopy();
  const [widgets, setWidgets] = useState<SavedWidget[] | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [query, setQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  useEffect(() => {
    let stale = false;
    actions.list().then(
      (list) => { if (!stale) setWidgets(list); },
      (e) => { if (!stale) { setWidgets([]); setError(message(e)); } },
    );
    return () => { stale = true; };
  }, [actions]);

  const run = async (job: () => Promise<void>) => {
    setError(null);
    try { await job(); } catch (e) { if (live.current) setError(message(e)); }
  };

  const replace = (next: SavedWidget) =>
    setWidgets((list) => {
      const all = list ?? [];
      return all.some((w) => w.id === next.id) ? all.map((w) => (w.id === next.id ? next : w)) : [...all, next];
    });

  const rename = (w: SavedWidget, name: string) => {
    setRenamingId(null);
    void run(async () => replace(await actions.update(w.id, forHub({ ...toInput(w), name }, actions.layout))));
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
        setWidgets((list) => (list ?? []).filter((x) => x.id !== w.id));
      });
    })();
  };

  const duplicate = (w: SavedWidget) => void run(async () => {
    const input = { ...toInput(w), name: copyName(w.name, t("hub.admin.widgets.copy_suffix")) };
    replace(await actions.create(forHub(input, actions.layout)));
  });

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
        <button
          type="button"
          className="btn-primary btn-small"
          onClick={() => setEditing({ saved: null, initial: newWidgetInput(t("hub.admin.widgets.new_name")) })}
        >
          {t("hub.admin.widgets.new")}
        </button>
      </div>
      {error && <p role="alert" className="error-text">{hubErrorText(error)}</p>}
      <WidgetList
        widgets={shown}
        renamingId={renamingId}
        copiedId={copied?.startsWith("row:") ? copied.slice(4) : null}
        emptyText={emptyText}
        onEdit={(w) => setEditing({ saved: w, initial: toInput(w) })}
        onCopy={(w) => copy(`row:${w.id}`, widgetEmbedCode(hubUrl, w))}
        onDuplicate={duplicate}
        onStartRename={setRenamingId}
        onRename={rename}
        onStopRename={() => setRenamingId(null)}
        onDelete={remove}
      />
      {editing && (
        <WidgetEditorModal
          hubUrl={hubUrl}
          actions={actions}
          saved={editing.saved}
          initial={editing.initial}
          invites={invites}
          onCreateInvite={onCreateInvite}
          voiceRooms={voiceRooms}
          onSaved={(w) => { replace(w); setEditing(null); }}
          onClose={() => setEditing(null)}
        />
      )}
      {dialog}
    </div>
  );
}
