import { useTranslation } from "react-i18next";
import { fileToCoverDataUrl } from "../../utils/imageFile";

export const COVER_COLORS = ["#1f6f66", "#1e3a8a", "#7c3aed", "#b45309"];

interface Props {
  accent: string | null;
  hasImage: boolean;
  onAccent: (color: string | null) => void;
  onImage: (dataUrl: string) => void;
}

/** The "Copertina" chip on the card's cover: four colours and an image. */
export function ProfileCoverControls({ accent, hasImage, onAccent, onImage }: Props) {
  const { t } = useTranslation();

  async function pick(file: File | undefined) {
    if (!file) return;
    try {
      onImage(await fileToCoverDataUrl(file));
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      alert(code === "not_image" ? t("settings.profile.cover.error_not_image") : code === "too_large" ? t("settings.profile.cover.error_too_large") : t("settings.profile.cover.error_load_failed"));
    }
  }

  return (
    <div className="pc-cover-controls">
      <span>{t("settings.profile.cover.label")}</span>
      {COVER_COLORS.map((c) => {
        const on = !hasImage && accent === c;
        return (
          <button
            key={c}
            type="button"
            className={`pc-swatch${on ? " on" : ""}`}
            style={{ background: c }}
            aria-pressed={on}
            aria-label={`${t("settings.profile.cover.label")} ${c}`}
            onClick={() => onAccent(on ? null : c)}
          />
        );
      })}
      <label className="pc-cover-image">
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
    </div>
  );
}
