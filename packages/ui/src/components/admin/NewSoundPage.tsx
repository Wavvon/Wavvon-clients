import type { components } from "@wavvon/sdk";
import { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { EmojiPicker } from "../content/EmojiPicker";
import { useSettingsSubpage } from "../settings/SettingsSubpage";
import { SettingsCard, SettingsCardRow } from "../settings/voice/SettingsCard";
import { SoundClipWaveform } from "./SoundClipWaveform";
import {
  clipNameFromFile,
  formatClipSeconds,
  formatClipTime,
  initialSelection,
  moveHandle,
  parseClipTime,
  waveformPeaks,
  type ClipSelection,
} from "../../utils/soundClip";
import { canEncodeOpus, decodeAudioFile, encodeSoundClip, type DecodedAudio } from "../../utils/encodeSoundClip";
import { hubErrorText } from "../../utils/hubErrorText";

export type SoundClipLimits = components["schemas"]["SoundboardSettings"];

interface Props {
  file: File;
  limits: SoundClipLimits;
  /** The clip as Opus-in-Ogg bytes. */
  upload: (name: string, emoji: string | null, ogg: Uint8Array) => Promise<void>;
  /** Back to the list, after adding or on Annulla. */
  onClose: () => void;
}

/** The icons offered beside "altre…", as drawn on H-Suono. */
const QUICK_ICONS = ["🛬", "✈️", "🎺", "👏", "😂", "🚨"];
const BARS = 160;
const NAME_MAX = 32;

function TimeField({ label, value, onCommit }: { label: string; value: number; onCommit: (secs: number) => void }) {
  const { i18n } = useTranslation();
  const shown = formatClipTime(value, i18n.language);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  function commit() {
    const secs = parseClipTime(text);
    if (secs === null) setText(shown);
    else onCommit(secs);
  }
  return (
    <label className="sc-time">
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") commit(); }}
      />
    </label>
  );
}

/** H-Suono: a new soundboard sound cut from any audio file. Only the chosen
 *  piece, converted to Opus-in-Ogg here, reaches the hub. */
export function NewSoundPage({ file: firstFile, limits, upload, onClose }: Props) {
  const { t, i18n } = useTranslation();
  useSettingsSubpage({ title: t("hub.admin.soundboard.new.title"), onBack: onClose });
  const [file, setFile] = useState(firstFile);
  const [audio, setAudio] = useState<DecodedAudio | null>(null);
  const [sel, setSel] = useState<ClipSelection>({ start: 0, end: 0 });
  const [name, setName] = useState(clipNameFromFile(firstFile.name));
  const [emoji, setEmoji] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [encodable, setEncodable] = useState(true);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const playback = useRef<{ ctx: AudioContext; src: AudioBufferSourceNode } | null>(null);
  const maxSecs = limits.max_clip_secs;

  useEffect(() => {
    void canEncodeOpus().then(setEncodable);
    return () => { void playback.current?.ctx.close(); };
  }, []);

  useEffect(() => {
    let live = true;
    setAudio(null);
    setError(null);
    decodeAudioFile(file)
      .then((a) => {
        if (!live) return;
        setAudio(a);
        setSel(initialSelection(a.duration, maxSecs));
      })
      .catch(() => { if (live) setError(t("hub.admin.soundboard.new.error_decode")); });
    return () => { live = false; };
  }, [file, maxSecs, t]);

  const peaks = useMemo(() => (audio ? waveformPeaks(audio.channels, BARS) : []), [audio]);

  function stop() {
    const p = playback.current;
    playback.current = null;
    if (p) {
      try { p.src.stop(); } catch { /* already ended */ }
      void p.ctx.close();
    }
  }

  async function listen() {
    if (!audio) return;
    stop();
    const ctx = new AudioContext({ sampleRate: audio.sampleRate });
    const buf = ctx.createBuffer(audio.channels.length, audio.channels[0].length, audio.sampleRate);
    audio.channels.forEach((ch, i) => buf.copyToChannel(ch as Float32Array<ArrayBuffer>, i));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = () => { if (playback.current?.src === src) stop(); };
    playback.current = { ctx, src };
    src.start(0, sel.start, sel.end - sel.start);
  }

  async function add() {
    if (!audio || !name.trim()) return;
    stop();
    setBusy(true);
    setError(null);
    try {
      const clip = await encodeSoundClip(audio, sel, limits);
      await upload(name.trim(), emoji, clip);
      onClose();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }

  const length = sel.end - sel.start;
  return (
    <section>
      <h1>{t("hub.admin.soundboard.new.title")}</h1>
      <p className="st-lead">{t("hub.admin.soundboard.new.lead")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.soundboard.new.piece")}</h2>
        <SettingsCard className="sc-card">
          <div className="sc-file">
            <span className="sc-file-name"><span aria-hidden="true">♪</span> {file.name}</span>
            {audio && <span className="sc-file-length">{formatClipTime(audio.duration, i18n.language, false)}</span>}
            <button type="button" className="st-link sc-file-change" onClick={() => fileRef.current?.click()}>
              {t("hub.admin.soundboard.new.change_file")}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              hidden
              aria-label={t("hub.admin.soundboard.new.change_file")}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) { stop(); setFile(f); setName((n) => n || clipNameFromFile(f.name)); }
              }}
            />
          </div>
          {audio ? (
            <>
              <SoundClipWaveform peaks={peaks} duration={audio.duration} maxSecs={maxSecs} selection={sel} onChange={setSel} />
              <div className="sc-controls">
                <button type="button" className="btn-primary" onClick={() => void listen()}>
                  {t("hub.admin.soundboard.new.listen")}
                </button>
                <TimeField
                  label={t("hub.admin.soundboard.new.start")}
                  value={sel.start}
                  onCommit={(s) => setSel(moveHandle(sel, "start", s, audio.duration, maxSecs))}
                />
                <TimeField
                  label={t("hub.admin.soundboard.new.end")}
                  value={sel.end}
                  onCommit={(s) => setSel(moveHandle(sel, "end", s, audio.duration, maxSecs))}
                />
                <span className="sc-length">
                  <Trans
                    i18nKey="hub.admin.soundboard.new.length"
                    values={{ length: formatClipSeconds(length, i18n.language), max: maxSecs }}
                    components={{ b: <strong /> }}
                  />
                </span>
              </div>
            </>
          ) : (
            !error && <p className="muted sc-loading">{t("hub.admin.soundboard.loading")}</p>
          )}
        </SettingsCard>
        <p className="pp-foot sc-hint">{t("hub.admin.soundboard.new.hint")}</p>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.soundboard.new.look")}</h2>
        <SettingsCard>
          <SettingsCardRow title={t("hub.admin.soundboard.new.name")} description={t("hub.admin.soundboard.new.name_desc")} htmlFor="new-sound-name">
            <input id="new-sound-name" type="text" className="sc-name" maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
          </SettingsCardRow>
          <SettingsCardRow title={t("hub.admin.soundboard.new.icon")} description={t("hub.admin.soundboard.new.icon_desc")}>
            <div className="sc-icons">
              {[...QUICK_ICONS, ...(emoji && !QUICK_ICONS.includes(emoji) ? [emoji] : [])].map((e) => (
                <button
                  key={e}
                  type="button"
                  className={`sc-icon${emoji === e ? " selected" : ""}`}
                  aria-pressed={emoji === e}
                  onClick={() => setEmoji(emoji === e ? null : e)}
                >
                  {e}
                </button>
              ))}
              <EmojiPicker onPick={setEmoji} unicodeOnly buttonClassName="st-link" triggerLabel={t("hub.admin.soundboard.new.icon_more")} />
            </div>
          </SettingsCardRow>
        </SettingsCard>
      </div>

      {!encodable && <p className="vs-error" role="alert">{t("hub.admin.soundboard.new.error_encode")}</p>}
      {error && <p className="vs-error" role="alert">{hubErrorText(error)}</p>}
      <div className="sc-foot">
        <button type="button" className="btn-secondary" onClick={() => { stop(); onClose(); }}>{t("modal.cancel")}</button>
        <button type="button" className="btn-primary" disabled={!audio || !name.trim() || busy || !encodable} onClick={() => void add()}>
          {busy ? t("hub.admin.soundboard.new.adding") : t("hub.admin.soundboard.new.add")}
        </button>
      </div>
    </section>
  );
}
