import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { askPicture, pictureErrorKey } from "../PictureEditor";
import { EditIcon } from "../Icons";

/** What the colour picker starts from when the card has no colour yet. */
const DEFAULT_COVER = "#1f6f66";

interface Props {
  accent: string | null;
  hasImage: boolean;
  onAccent: (color: string | null) => void;
  onImage: (dataUrl: string) => void;
}

/** The pencil on the card's cover, like the hub card's banner: any colour or an image. */
export function ProfileCoverControls({ accent, hasImage, onAccent, onImage }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Closes the panel only, not the settings around it.
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const url = await askPicture(file, "cover");
      if (url) onImage(url);
    } catch (e) {
      setError(t(pictureErrorKey(e)));
      setOpen(true);
    }
  }

  return (
    <div className="pc-cover-controls" ref={box}>
      <button
        type="button"
        className="hce-pen"
        aria-label={t("settings.profile.cover.change")}
        title={t("settings.profile.cover.change")}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <EditIcon size={14} />
      </button>
      {open && (
        <div className="hce-bg-panel pc-cover-panel" role="dialog" aria-label={t("settings.profile.cover.change")}>
          <label className="btn-small">
            {t("settings.profile.cover.image")}
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                void pick(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <input
            type="color"
            value={accent ?? DEFAULT_COVER}
            onChange={(e) => onAccent(e.target.value)}
            aria-label={t("settings.profile.cover.color")}
            title={t("settings.profile.cover.color")}
          />
          <button type="button" className="btn-small" disabled={!accent && !hasImage} onClick={() => onAccent(null)}>
            {t("settings.profile.cover.clear")}
          </button>
          {error && <p className="error-text" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
