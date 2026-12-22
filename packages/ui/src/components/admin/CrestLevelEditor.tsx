import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CrestMark } from "../users/CrestMark";
import type { CrestLevelDraft } from "./CrestEditor";
import { hubErrorText } from "../../utils/hubErrorText";

const TEXT_MAX = 10;
const ALT_MAX = 120;
const IMAGE_MAX_BYTES = 64 * 1024;
const IMAGE_TYPES = ["image/png", "image/webp"];

interface Props {
  level: number;
  levelName: string;
  hubName: string;
  value: CrestLevelDraft;
  onChange: (draft: CrestLevelDraft) => void;
}

/** One crest level, open under its row: drawn (icon, text, colours) or an
 *  uploaded image, with the preview (hub-crest.md). Edits go to the draft. */
export function CrestLevelEditor({ level, levelName, hubName, value: d, onChange }: Props) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<CrestLevelDraft>) => onChange({ ...d, ...patch });
  const gradient = d.colors.length > 1;
  const colors = d.colors.length ? d.colors : ["#1e3a8a"];
  const preview = {
    hub_url: "",
    hub_name: hubName,
    level,
    level_name: levelName,
    kind: d.kind,
    icon: d.icon || undefined,
    text: d.text || undefined,
    colors,
    image_url: d.imagePreview ?? undefined,
    alt: d.alt || undefined,
    verified: true,
  };

  function pickFile(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setError(t("hub.admin.crest.image_type"));
    if (file.size > IMAGE_MAX_BYTES) return setError(t("hub.admin.crest.image_size"));
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") set({ image: reader.result, imagePreview: reader.result });
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="pp-crest-editor">
      <div className="vs-seg" role="tablist">
        {(["editor", "image"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={d.kind === k} className={d.kind === k ? "active" : undefined} onClick={() => set({ kind: k, colors })}>
            {t(`hub.admin.crest.kind.${k}`)}
          </button>
        ))}
      </div>

      {d.kind === "editor" ? (
        <div className="pp-crest-fields">
          <label>
            <span className="vs-row-desc">{t("hub.admin.crest.icon")}</span>
            <input value={d.icon ?? ""} maxLength={16} onChange={(e) => set({ icon: e.target.value })} style={{ width: 80 }} />
          </label>
          <label>
            <span className="vs-row-desc">{t("hub.admin.crest.text", { max: TEXT_MAX })}</span>
            <input value={d.text ?? ""} maxLength={TEXT_MAX} onChange={(e) => set({ text: e.target.value })} />
          </label>
          <span className="pp-crest-colors">
            <span className="vs-row-desc">{t("hub.admin.crest.colors")}</span>
            <span className="st-row-detail">
              <input type="color" aria-label={t("hub.admin.crest.color_1")} value={colors[0]} onChange={(e) => set({ colors: [e.target.value, ...colors.slice(1)] })} />
              {gradient && (
                <input type="color" aria-label={t("hub.admin.crest.color_2")} value={colors[1]} onChange={(e) => set({ colors: [colors[0], e.target.value] })} />
              )}
              <label className="checkbox-label">
                <input type="checkbox" checked={gradient} onChange={(e) => set({ colors: e.target.checked ? [colors[0], "#0ea5e9"] : [colors[0]] })} />
                {t("hub.admin.crest.gradient")}
              </label>
            </span>
          </span>
        </div>
      ) : (
        <div className="pp-crest-fields">
          <p className="vs-row-desc">{t("hub.admin.crest.image_hint")}</p>
          <input type="file" accept="image/png,image/webp" aria-label={t("hub.admin.crest.image_pick")} onChange={(e) => pickFile(e.target.files?.[0])} />
          <label>
            <span className="vs-row-desc">{t("hub.admin.crest.alt")}</span>
            <input value={d.alt ?? ""} maxLength={ALT_MAX} onChange={(e) => set({ alt: e.target.value })} style={{ width: "100%" }} />
          </label>
        </div>
      )}

      <div className="st-row-detail">
        <span className="vs-row-desc">{t("hub.admin.crest.preview")}</span>
        <span className="user-name">{t("hub.admin.crest.preview_name")}</span><CrestMark card={false} crest={preview} />
        <span className="user-name">{t("hub.admin.crest.preview_name")}</span><CrestMark card={false} crest={preview} size={24} />
      </div>
      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
    </div>
  );
}
