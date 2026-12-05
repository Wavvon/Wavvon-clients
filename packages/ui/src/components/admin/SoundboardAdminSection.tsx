import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import type { SoundboardClip } from "../../types";
import { ErrorRetry } from "../ErrorRetry";
import { useConfirm } from "../ConfirmDialog";
import { SettingRow } from "../SettingRow";
import { NewSoundPage, type SoundClipLimits } from "./NewSoundPage";
import { FALLBACK_CLIP_LIMITS } from "../../utils/soundClip";

const OGG_TYPE = "audio/ogg";

function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatSize(bytes: number): string {
  return `${Math.ceil(bytes / 1024)} KB`;
}

export interface SoundboardAdminSectionActions {
  listSoundboardClips: () => Promise<SoundboardClip[]>;
  uploadSoundboardClip: (name: string, emoji: string | null, audio: Blob) => Promise<SoundboardClip>;
  deleteSoundboardClip: (id: string) => Promise<void>;
  fetchSoundboardAudioBytes: (clipId: string) => Promise<ArrayBuffer>;
  /** `GET /soundboard/settings`, on hubs with `soundboard.cliplimit`;
   *  without it a clip is held to the old fixed 10 s / 512 KB. */
  getSoundboardSettings?: () => Promise<SoundClipLimits>;
}

interface Props {
  actions: SoundboardAdminSectionActions;
}

export function SoundboardAdminSection({ actions }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [clips, setClips] = useState<SoundboardClip[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newFile, setNewFile] = useState<File | null>(null);
  const [limits, setLimits] = useState<SoundClipLimits>(FALLBACK_CLIP_LIMITS);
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

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openNewSound(file: File) {
    setError(null);
    if (actions.getSoundboardSettings) {
      try {
        setLimits(await actions.getSoundboardSettings());
      } catch (e) {
        setError(String(e));
        return;
      }
    }
    setNewFile(file);
  }

  if (newFile) {
    return (
      <NewSoundPage
        file={newFile}
        limits={limits}
        upload={async (name, emoji, ogg) => { await actions.uploadSoundboardClip(name, emoji, new Blob([ogg as BlobPart], { type: OGG_TYPE })); }}
        onClose={() => { setNewFile(null); void load(); }}
      />
    );
  }

  async function handleDelete(id: string) {
    if (!(await confirm({
      title: t("hub.admin.soundboard.delete_confirm"),
      confirmLabel: t("hub.admin.soundboard.delete"),
      danger: true,
    }))) return;
    setError(null);
    try {
      await actions.deleteSoundboardClip(id);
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

  return (
    <section>
      {dialog}
      <h1>{t("hub.admin.soundboard.title")}</h1>
      <p className="muted">{t("hub.admin.soundboard.hint")}</p>

      {error && clips !== null && <p className="error-text">{error}</p>}

      <div className="settings-row">
        <button type="button" onClick={() => fileRef.current?.click()}>{t("hub.admin.soundboard.add_sound")}</button>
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

      {clips === null ? (
        error ? <ErrorRetry message={error} onRetry={load} /> : <p className="muted">{t("hub.admin.soundboard.loading")}</p>
      ) : clips.length === 0 ? null : (
        <div>
          {clips.map((clip) => (
            <SettingRow
              key={clip.id}
              title={clip.name}
              // A clip the hub ships with has no uploader (reported as "").
              state={clip.uploader
                ? t("hub.admin.soundboard.state.clip", {
                    duration: formatDuration(clip.duration_ms),
                    size: formatSize(clip.size_bytes),
                    who: formatPubkey(clip.uploader),
                  })
                : t("hub.admin.soundboard.state.clip_builtin", {
                    duration: formatDuration(clip.duration_ms),
                    size: formatSize(clip.size_bytes),
                  })}
              meta={clip.emoji ?? undefined}
            >
              <div className="settings-row">
                <button
                  className="btn-small"
                  disabled={playingId === clip.id}
                  onClick={() => handlePreviewPlay(clip)}
                >
                  {playingId === clip.id ? t("hub.admin.soundboard.playing") : t("hub.admin.soundboard.play")}
                </button>
                <button className="btn-small danger" onClick={() => handleDelete(clip.id)}>
                  {t("hub.admin.soundboard.delete")}
                </button>
              </div>
            </SettingRow>
          ))}
        </div>
      )}
    </section>
  );
}
