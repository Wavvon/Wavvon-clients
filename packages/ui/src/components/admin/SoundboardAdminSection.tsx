import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { SoundboardClip } from "../../types";
import { ErrorRetry } from "../ErrorRetry";
import { useConfirm } from "../ConfirmDialog";
import { EmojiPicker } from "../content/EmojiPicker";
import { useDraftSection } from "../settings/SettingsDraft";
import { SettingsListRow } from "../settings/SettingsListRow";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { useNames, type NameSource } from "./useNames";
import { NewSoundPage, type SoundClipLimits } from "./NewSoundPage";
import { FALLBACK_CLIP_LIMITS } from "../../utils/soundClip";
import { hubErrorText } from "../../utils/hubErrorText";

const OGG_TYPE = "audio/ogg";
const MIN_SECS = 1;
const MAX_SECS = 60;

export interface SoundboardAdminSectionActions {
  listSoundboardClips: () => Promise<SoundboardClip[]>;
  uploadSoundboardClip: (name: string, emoji: string | null, audio: Blob) => Promise<SoundboardClip>;
  deleteSoundboardClip: (id: string) => Promise<void>;
  fetchSoundboardAudioBytes: (clipId: string) => Promise<ArrayBuffer>;
  /** `GET /soundboard/settings`, on hubs with `soundboard.cliplimit`;
   *  without it a clip is held to the old fixed 10 s / 512 KB. */
  getSoundboardSettings?: () => Promise<SoundClipLimits>;
  /** `PATCH /soundboard/settings`, with `getSoundboardSettings`. */
  saveSoundboardSettings?: (maxClipSecs: number) => Promise<SoundClipLimits>;
  /** `PATCH /soundboard/{id}`, on hubs with `content.edit`. */
  updateSoundboardClipEmoji?: (id: string, emoji: string | null) => Promise<unknown>;
}

interface Props {
  actions: SoundboardAdminSectionActions;
  /** Names the uploader of a sound; the short key stands in for one nobody can name. */
  names: NameSource;
}

/** H-Soundboard: each sound with its icon, a way to hear it and to take it
 *  out, "+ Aggiungi un suono" opening H-Suono, and the longest piece a new
 *  sound may be. Icons and the duration are a draft until Save; adding and
 *  removing a sound happen at once. */
export function SoundboardAdminSection({ actions, names }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [clips, setClips] = useState<SoundboardClip[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newFile, setNewFile] = useState<File | null>(null);
  const [limits, setLimits] = useState<SoundClipLimits | null>(null);
  const [maxDraft, setMaxDraft] = useState("");
  const [icons, setIcons] = useState<Record<string, string>>({});
  const nameOf = useNames((clips ?? []).map((c) => c.uploader), names);
  const fileRef = useRef<HTMLInputElement>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      setClips(await actions.listSoundboardClips());
    } catch (e) {
      setError(String(e));
    }
  }

  async function loadLimits() {
    if (!actions.getSoundboardSettings) return;
    const l = await actions.getSoundboardSettings();
    setLimits(l);
    setMaxDraft(String(l.max_clip_secs));
    return l;
  }

  useEffect(() => {
    void load();
    loadLimits().catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const maxSecs = Math.floor(Number(maxDraft));
  const maxChanged = !!limits && maxDraft !== "" && maxSecs !== limits.max_clip_secs;
  const iconChanges = (clips ?? []).filter((c) => icons[c.id] !== undefined && icons[c.id] !== (c.emoji ?? ""));
  useDraftSection(
    "soundboard",
    iconChanges.length + (maxChanged ? 1 : 0),
    async () => {
      if (maxChanged) {
        if (!Number.isFinite(maxSecs) || maxSecs < MIN_SECS || maxSecs > MAX_SECS) {
          throw new Error(t("hub.admin.soundboard.max_range"));
        }
        const l = await actions.saveSoundboardSettings!(maxSecs);
        setLimits(l);
        setMaxDraft(String(l.max_clip_secs));
      }
      for (const c of iconChanges) await actions.updateSoundboardClipEmoji!(c.id, icons[c.id] || null);
      setIcons({});
      await load();
    },
    () => {
      setIcons({});
      if (limits) setMaxDraft(String(limits.max_clip_secs));
    },
  );

  async function openNewSound(file: File) {
    setError(null);
    try {
      await loadLimits();
    } catch (e) {
      setError(String(e));
      return;
    }
    setNewFile(file);
  }

  if (newFile) {
    return (
      <NewSoundPage
        file={newFile}
        limits={limits ?? FALLBACK_CLIP_LIMITS}
        upload={async (name, emoji, ogg) => { await actions.uploadSoundboardClip(name, emoji, new Blob([ogg as BlobPart], { type: OGG_TYPE })); }}
        onClose={() => { setNewFile(null); void load(); }}
      />
    );
  }

  async function handleDelete(clip: SoundboardClip) {
    if (!(await confirm({
      title: t("hub.admin.soundboard.delete_confirm", { name: clip.name }),
      confirmLabel: t("hub.admin.soundboard.delete"),
      danger: true,
    }))) return;
    setError(null);
    try {
      await actions.deleteSoundboardClip(clip.id);
      await load();
    } catch (e) {
      setError(String(e));
    }
  }

  async function handlePreviewPlay(clip: SoundboardClip) {
    setError(null);
    try {
      const bytes = await actions.fetchSoundboardAudioBytes(clip.id);
      const url = URL.createObjectURL(new Blob([bytes], { type: OGG_TYPE }));
      setPlayingId(clip.id);
      const audio = new Audio(url);
      audio.onended = () => { setPlayingId((cur) => (cur === clip.id ? null : cur)); URL.revokeObjectURL(url); };
      await audio.play();
    } catch (e) {
      setPlayingId(null);
      setError(String(e));
    }
  }

  const canEditIcon = !!actions.updateSoundboardClipEmoji;
  const enter = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") e.currentTarget.blur(); };

  return (
    <section>
      {dialog}
      <h1>{t("hub.admin.soundboard.title")}</h1>
      <p className="st-lead">{t("hub.admin.soundboard.hint")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.soundboard.sounds")}</h2>
        <SettingsCard>
          {clips === null && (error
            ? <ErrorRetry message={error} onRetry={load} />
            : <p className="muted md-empty">{t("hub.admin.soundboard.loading")}</p>)}
          {clips?.map((clip, i) => {
            const icon = icons[clip.id] ?? clip.emoji ?? "";
            const duration = t("hub.admin.soundboard.duration", { secs: Math.max(1, Math.round(clip.duration_ms / 1000)) });
            const iconText = !icon
              ? t("hub.admin.soundboard.no_icon", { duration })
              : canEditIcon && i === 0
                ? t("hub.admin.soundboard.change_icon", { duration })
                : duration;
            const description = clip.uploader
              ? `${iconText} · ${t("hub.admin.soundboard.uploaded_by", { who: nameOf(clip.uploader) })}`
              : iconText;
            const tile = icon
              ? <span className="ct-sound-icon">{icon}</span>
              : <span className="ct-sound-icon empty">{t("hub.admin.soundboard.icon_placeholder")}</span>;
            return (
              <SettingsListRow
                key={clip.id}
                lead={canEditIcon ? (
                  <EmojiPicker
                    unicodeOnly
                    buttonClassName="ct-sound-icon-btn"
                    triggerLabel={t("hub.admin.soundboard.icon_label", { name: clip.name })}
                    triggerContent={tile}
                    onPick={(e) => setIcons((m) => ({ ...m, [clip.id]: e }))}
                  />
                ) : tile}
                title={clip.name}
                description={description}
              >
                {canEditIcon && icon && (
                  <button
                    type="button"
                    className="btn-small"
                    aria-label={t("hub.admin.soundboard.clear_icon_label", { name: clip.name })}
                    onClick={() => setIcons((m) => ({ ...m, [clip.id]: "" }))}
                  >
                    {t("hub.admin.soundboard.clear_icon")}
                  </button>
                )}
                <button
                  type="button"
                  className="btn-small"
                  disabled={playingId === clip.id}
                  onClick={() => void handlePreviewPlay(clip)}
                >
                  {playingId === clip.id ? t("hub.admin.soundboard.playing") : t("hub.admin.soundboard.play")}
                </button>
                <button type="button" className="btn-small danger" onClick={() => void handleDelete(clip)}>
                  {t("hub.admin.soundboard.delete")}
                </button>
              </SettingsListRow>
            );
          })}
          <div className="ct-add-row">
            <button type="button" className="btn-small" onClick={() => fileRef.current?.click()}>{t("hub.admin.soundboard.add_sound")}</button>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              hidden
              aria-label={t("hub.admin.soundboard.add_sound")}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void openNewSound(f);
              }}
            />
          </div>
          {limits && actions.saveSoundboardSettings && (
            <SettingsListRow title={t("hub.admin.soundboard.max")} description={t("hub.admin.soundboard.max_desc")}>
              <label className="pp-unit-field">
                <input
                  type="number"
                  aria-label={t("hub.admin.soundboard.max")}
                  min={MIN_SECS}
                  max={MAX_SECS}
                  value={maxDraft}
                  onChange={(e) => setMaxDraft(e.target.value)}
                  onKeyDown={enter}
                />
                <span>{t("hub.admin.soundboard.secs_unit")}</span>
              </label>
            </SettingsListRow>
          )}
        </SettingsCard>
        {error && clips !== null && <p className="vs-error" role="alert">{hubErrorText(error)}</p>}
      </div>
    </section>
  );
}
