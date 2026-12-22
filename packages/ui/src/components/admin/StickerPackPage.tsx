import { useRef, useState, type DragEvent } from "react";
import { Trans, useTranslation } from "react-i18next";
import type { Sticker, StickerPack } from "../../types";
import { formatBytes, stickerNameFromFile } from "../../utils/contentFiles";
import { stickerErrorKey, stickerSrc } from "../../utils/stickers";
import { useConfirm } from "../ConfirmDialog";
import { useSettingsSubpage } from "../settings/SettingsSubpage";
import { SettingsCard, SettingsCardRow } from "../settings/voice/SettingsCard";
import type { StickerPacksActions } from "./StickersPage";
import { hubErrorText } from "../../utils/hubErrorText";

const STICKER_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** H-Pacchetto: one pack's name, a drop area for many images at once, its
 *  stickers with their names and ×, and deleting the pack. */
type Tile = { key: string; file: string; refused?: string };

export function PackView({
  pack, name, onName, stickerName, onStickerName, hubUrl, maxFile, actions, reload, onBack,
}: {
  pack: StickerPack;
  name: string;
  onName: (v: string) => void;
  stickerName: (s: Sticker) => string;
  onStickerName?: (id: string, v: string) => void;
  hubUrl: string;
  maxFile: number | null;
  actions: StickerPacksActions;
  reload: () => Promise<void>;
  onBack: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const shown = name.trim() || pack.name;
  useSettingsSubpage({ title: shown, onBack });

  async function add(files: File[]) {
    const queue = files.map((f, i) => ({ f, key: `${Date.now()}-${i}` }));
    setTiles((ts) => [...ts, ...queue.map(({ f, key }) => ({ key, file: f.name }))]);
    const refuse = (key: string, refused: string) =>
      setTiles((ts) => ts.map((x) => (x.key === key ? { ...x, refused } : x)));
    for (const { f, key } of queue) {
      if (!STICKER_TYPES.includes(f.type)) {
        refuse(key, t("hub.admin.stickers.not_image"));
        continue;
      }
      if (maxFile !== null && f.size > maxFile) {
        refuse(key, t("hub.admin.stickers.too_large", { size: formatBytes(f.size, i18n.language), max: formatBytes(maxFile, i18n.language) }));
        continue;
      }
      try {
        await actions.uploadSticker(pack.id, stickerNameFromFile(f.name), f);
        await reload();
        setTiles((ts) => ts.filter((x) => x.key !== key));
      } catch (e) {
        refuse(key, t(stickerErrorKey(e, "manage")));
      }
    }
  }

  async function remove(s: Sticker) {
    setError(null);
    try {
      await actions.removeSticker(pack.id, s.id);
      await reload();
    } catch (e) {
      setError(t(stickerErrorKey(e, "manage")));
    }
  }

  async function deletePack() {
    const ok = await confirm({
      title: t("hub.admin.stickers.delete_pack_confirm", { name: shown }),
      confirmLabel: t("hub.admin.stickers.delete"),
      danger: true,
    });
    if (!ok) return;
    setError(null);
    try {
      await actions.deletePack(pack.id);
      onName(pack.name);
      await reload();
      onBack();
    } catch (e) {
      setError(t(stickerErrorKey(e, "manage")));
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDrag(false);
    void add(Array.from(e.dataTransfer.files));
  }

  const count = pack.stickers.length;
  const limit = maxFile !== null ? formatBytes(maxFile, i18n.language) : null;
  return (
    <section>
      {dialog}
      <h1>{shown}</h1>
      <p className="st-lead">{t("hub.admin.stickers.pack_lead", { count })}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.stickers.pack")}</h2>
        <SettingsCard>
          <SettingsCardRow title={t("hub.admin.stickers.name")} description={t("hub.admin.stickers.name_desc")} htmlFor="sticker-pack-name">
            <input id="sticker-pack-name" type="text" className="ct-name-input" maxLength={64} value={name} onChange={(e) => onName(e.target.value)} />
          </SettingsCardRow>
        </SettingsCard>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.stickers.stickers", { count })}</h2>
        <div
          className={`ct-drop${drag ? " over" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
        >
          <strong>{t("hub.admin.stickers.drop")}</strong>
          <span className="muted">
            <Trans
              i18nKey={limit ? "hub.admin.stickers.drop_hint" : "hub.admin.stickers.drop_hint_nolimit"}
              values={{ max: limit }}
              components={{ pick: <button type="button" className="st-link" onClick={() => fileRef.current?.click()} /> }}
            />
          </span>
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            accept={STICKER_TYPES.join(",")}
            aria-label={t("hub.admin.stickers.pick")}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              void add(files);
            }}
          />
        </div>
        <div className="ct-sticker-grid">
          {pack.stickers.map((s) => (
            <div key={s.id} className="ct-sticker">
              <button
                type="button"
                className="ct-sticker-x"
                aria-label={t("hub.admin.stickers.remove", { name: stickerName(s) })}
                title={t("hub.admin.stickers.remove", { name: stickerName(s) })}
                onClick={() => void remove(s)}
              >
                ×
              </button>
              <img src={stickerSrc(hubUrl, s.sha256)} alt="" className="ct-sticker-img" />
              {editing === s.id && onStickerName ? (
                <input
                  autoFocus
                  type="text"
                  className="ct-sticker-name-input"
                  aria-label={t("hub.admin.stickers.sticker_name")}
                  maxLength={32}
                  value={stickerName(s)}
                  onChange={(e) => onStickerName(s.id, e.target.value)}
                  onBlur={() => setEditing(null)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") setEditing(null); }}
                />
              ) : onStickerName ? (
                <button type="button" className="ct-sticker-name" onClick={() => setEditing(s.id)}>{stickerName(s)}</button>
              ) : (
                <span className="ct-sticker-name">{stickerName(s)}</span>
              )}
            </div>
          ))}
          {tiles.map((x) => (
            <div key={x.key} className={`ct-sticker ct-tile${x.refused ? " refused" : ""}`} role={x.refused ? "alert" : undefined}>
              {x.refused ? (
                <>
                  <span className="ct-tile-file">{x.file}</span>
                  <span className="ct-tile-reason">{x.refused}</span>
                </>
              ) : (
                <>
                  <span className="ct-progress" aria-hidden="true"><span /></span>
                  <span className="ct-tile-file muted">{x.file}</span>
                </>
              )}
            </div>
          ))}
        </div>
        {error && <p className="vs-error" role="alert">{hubErrorText(error)}</p>}
        <p className="pp-foot ct-foot">{t(onStickerName ? "hub.admin.stickers.foot" : "hub.admin.stickers.foot_no_rename")}</p>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.stickers.delete_title")}</h2>
        <SettingsCard>
          <SettingsCardRow title={t("hub.admin.stickers.delete_row", { name: shown })} description={t("hub.admin.stickers.delete_desc")}>
            <button type="button" className="btn-small danger" onClick={() => void deletePack()}>{t("hub.admin.stickers.delete")}</button>
          </SettingsCardRow>
        </SettingsCard>
      </div>
    </section>
  );
}
