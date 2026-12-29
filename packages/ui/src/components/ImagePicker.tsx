import { useState } from "react";
import { useTranslation } from "react-i18next";
import { askPicture, pictureErrorKey } from "./PictureEditor";

/** Drop zone and button for an avatar: the chosen file goes through the
 *  picture editor and comes back as a small data URL. */
export function ImagePicker({
  onPick,
  onClear,
  hasValue,
  buttonLabel,
}: {
  onPick: (dataUrl: string) => void;
  onClear: () => void;
  hasValue: boolean;
  buttonLabel: string;
}) {
  const { t } = useTranslation();
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setError(null);
    try {
      const url = await askPicture(file, "avatar");
      if (url) onPick(url);
    } catch (e) {
      setError(t(pictureErrorKey(e)));
    }
  }

  return (
    <div
      className={`image-picker ${dragOver ? "drag-over" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f) void handleFile(f);
      }}
    >
      <label className="btn-secondary image-picker-button">
        {buttonLabel}
        <input
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
            e.target.value = "";
          }}
        />
      </label>
      <span className="muted image-picker-hint hint-fine">{t("image_picker.drop_hint")}</span>
      {hasValue && (
        <button type="button" onClick={onClear} className="btn-secondary">
          {t("image_picker.clear")}
        </button>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
    </div>
  );
}
