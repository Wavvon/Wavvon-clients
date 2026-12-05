import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { HubEmoji } from "../../types";
import { cleanEmojiName, emojiNameFromFile, prepareEmojiImage } from "../../utils/contentFiles";
import { parseHubError } from "../../utils/stickers";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { useConfirm } from "../ConfirmDialog";
import { ErrorRetry } from "../ErrorRetry";
import { useDraftSection } from "../settings/SettingsDraft";
import { useSettingsSubpage } from "../settings/SettingsSubpage";
import { HubIconsSection, type HubIconsSectionActions } from "./HubIconsSection";

export interface HubEmojiActions {
  listEmojis: () => Promise<HubEmoji[]>;
  uploadEmoji: (name: string, mime: string, dataB64: string) => Promise<void>;
  /** `PATCH /admin/emojis/{id}`, on hubs with `content.edit`. */
  renameEmoji?: (id: string, name: string) => Promise<void>;
  deleteEmoji: (id: string) => Promise<void>;
}

interface Props {
  /** Custom emoji (`emojis.manage`); absent, only the icon library is reachable. */
  actions?: HubEmojiActions;
  hubUrl: string;
  /** The channel-icon library, for a viewer who may edit it. */
  icons?: HubIconsSectionActions;
}

type Uploading = { key: string; file: string };

/** H-Emoji: the hub's custom emoji as tiles. "Aggiungi" takes several images
 *  and names each from its file; clicking one renames or removes it. Names
 *  are a draft until Save; adding and removing happen at once. */
export function EmojiPage({ actions, hubUrl, icons }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [view, setView] = useState<"list" | "icons">("list");
  const [emojis, setEmojis] = useState<HubEmoji[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [uploading, setUploading] = useState<Uploading[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  // Escape closes the editor, not the settings around it.
  useCloseOnEscape(() => setOpen(null), open !== null);
  useSettingsSubpage(view === "icons" ? { title: t("hub.admin.emoji.icons_title"), onBack: () => setView("list") } : null);

  async function load() {
    if (!actions) return;
    setLoadError(null);
    try {
      setEmojis(await actions.listEmojis());
    } catch (e) {
      setLoadError(String(e));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renamed = (emojis ?? []).filter((e) => names[e.id] !== undefined && names[e.id] !== e.name);
  useDraftSection(
    "emoji-names",
    renamed.length,
    async () => {
      for (const e of renamed) {
        const name = names[e.id];
        if (!name) throw new Error(t("hub.admin.emoji.name_empty"));
        try {
          await actions!.renameEmoji!(e.id, name);
        } catch (err) {
          throw new Error(parseHubError(err).status === 409 ? t("hub.admin.emoji.name_taken", { name }) : String(err));
        }
      }
      setNames({});
      await load();
    },
    () => setNames({}),
  );

  async function add(files: File[]) {
    if (!actions || files.length === 0) return;
    setError(null);
    const taken = new Set((emojis ?? []).map((e) => names[e.id] ?? e.name));
    const queue = files.map((f, i) => {
      const name = emojiNameFromFile(f.name, taken);
      taken.add(name);
      return { file: f, name, key: `${Date.now()}-${i}` };
    });
    setUploading((u) => [...u, ...queue.map((q) => ({ key: q.key, file: q.file.name }))]);
    const failed: string[] = [];
    for (const q of queue) {
      try {
        const { mime, dataB64 } = await prepareEmojiImage(q.file);
        await actions.uploadEmoji(q.name, mime, dataB64);
      } catch (e) {
        const reason = e instanceof Error && (e.message === "too_large" || e.message === "not_image")
          ? t(e.message === "too_large" ? "hub.admin.emoji.error_too_large" : "hub.admin.emoji.error_not_image")
          : String(e);
        failed.push(t("hub.admin.emoji.add_failed", { file: q.file.name, reason }));
      }
      setUploading((u) => u.filter((x) => x.key !== q.key));
      await load();
    }
    if (failed.length) setError(failed.join(" "));
  }

  async function remove(e: HubEmoji) {
    if (!actions) return;
    const ok = await confirm({
      title: t("hub.admin.emoji.remove_confirm", { name: e.name }),
      confirmLabel: t("hub.admin.emoji.remove"),
      danger: true,
    });
    if (!ok) return;
    setOpen(null);
    setError(null);
    try {
      await actions.deleteEmoji(e.id);
      setNames((n) => {
        const next = { ...n };
        delete next[e.id];
        return next;
      });
      await load();
    } catch (err) {
      setError(String(err));
    }
  }

  if (view === "icons" && icons) return <HubIconsSection actions={icons} />;

  const base = hubUrl.replace(/\/+$/, "");
  const editing = emojis?.find((e) => e.id === open);
  const count = emojis?.length ?? 0;
  return (
    <section>
      {dialog}
      <h1>{t("settings.menu.hub.emoji")}</h1>
      <p className="st-lead">{t("hub.admin.emoji.lead")}</p>

      {actions && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.emoji.list", { count })}</h2>
          {emojis === null ? (
            loadError ? <ErrorRetry message={loadError} onRetry={load} /> : <p className="muted">{t("hub.admin.emoji.loading")}</p>
          ) : (
            <div className="ct-emoji-grid">
              {emojis.map((e) => {
                const name = names[e.id] ?? e.name;
                return (
                  <button
                    key={e.id}
                    type="button"
                    className={`ct-emoji${open === e.id ? " open" : ""}`}
                    aria-expanded={open === e.id}
                    title={`:${name}:`}
                    onClick={() => setOpen(open === e.id ? null : e.id)}
                  >
                    <img src={`${base}${e.url}`} alt="" className="ct-emoji-img" />
                    <span className="ct-emoji-name">:{name}:</span>
                  </button>
                );
              })}
              {uploading.map((u) => (
                <span key={u.key} className="ct-emoji ct-uploading" title={u.file}>
                  <span className="ct-progress" aria-hidden="true"><span /></span>
                  <span className="ct-emoji-name">{u.file}</span>
                </span>
              ))}
              <button type="button" className="ct-emoji ct-emoji-add" onClick={() => fileRef.current?.click()}>
                <span aria-hidden="true" className="ct-emoji-plus">+</span>
                {t("hub.admin.emoji.add")}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                multiple
                hidden
                aria-label={t("hub.admin.emoji.add")}
                onChange={(ev) => {
                  const files = Array.from(ev.target.files ?? []);
                  ev.target.value = "";
                  void add(files);
                }}
              />
            </div>
          )}
          {editing && actions && (
            <div className="ct-emoji-edit">
              <img src={`${base}${editing.url}`} alt="" className="ct-emoji-img" />
              {actions.renameEmoji ? (
                <label className="ct-emoji-edit-name">
                  <span aria-hidden="true">:</span>
                  <input
                    autoFocus
                    type="text"
                    aria-label={t("hub.admin.emoji.name")}
                    value={names[editing.id] ?? editing.name}
                    maxLength={32}
                    onChange={(ev) => setNames((n) => ({ ...n, [editing.id]: cleanEmojiName(ev.target.value) }))}
                    onKeyDown={(k) => { if (k.key === "Enter") setOpen(null); }}
                  />
                  <span aria-hidden="true">:</span>
                </label>
              ) : (
                <span className="ct-emoji-edit-name">:{editing.name}:</span>
              )}
              <button type="button" className="btn-small danger" onClick={() => void remove(editing)}>
                {t("hub.admin.emoji.remove")}
              </button>
            </div>
          )}
          {error && <p className="vs-error" role="alert">{error}</p>}
          <p className="pp-foot ct-foot">{t(actions.renameEmoji ? "hub.admin.emoji.foot" : "hub.admin.emoji.foot_no_rename")}</p>
        </div>
      )}

      {icons && (
        <p className="pp-foot ct-icons-link">
          <button type="button" className="st-link" onClick={() => setView("icons")}>{t("hub.admin.emoji.icons_link")}</button>
        </p>
      )}
    </section>
  );
}
