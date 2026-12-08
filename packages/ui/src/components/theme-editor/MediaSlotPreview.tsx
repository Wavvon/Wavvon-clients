import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { mimeOf } from "../../themes/mime";

interface Props {
  kind: "icons" | "sounds";
  path: string;
  bytes: Uint8Array | undefined;
  label: string;
}

/** What a slot holds: a thumbnail for an icon, a play button for a sound. */
export function MediaSlotPreview({ kind, path, bytes, label }: Props) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!bytes) return setUrl(null);
    const next = URL.createObjectURL(new Blob([bytes as BlobPart], { type: kind === "icons" ? mimeOf(path) : "audio/*" }));
    setUrl(next);
    return () => {
      audio.current?.pause();
      audio.current = null;
      URL.revokeObjectURL(next);
    };
  }, [bytes, kind, path]);

  if (!url) return null;
  if (kind === "icons") return <img className="te-slot-thumb" src={url} alt="" aria-hidden="true" />;
  return (
    <button
      type="button"
      className="btn-small btn-secondary"
      aria-label={t("themeeditor.media.play_for", { name: label })}
      onClick={() => {
        audio.current?.pause();
        audio.current = new Audio(url);
        void audio.current.play().catch(() => {});
      }}
    >
      {"▶"}
    </button>
  );
}
