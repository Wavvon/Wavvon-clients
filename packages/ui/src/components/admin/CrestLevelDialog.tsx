import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { FocusTrap } from "../FocusTrap";
import { CloseIcon } from "../Icons";
import { CrestMark } from "../users/CrestMark";
import type { CrestLevelDraft } from "./CrestEditor";

const TEXT_MAX = 10;
const ALT_MAX = 120;
const IMAGE_MAX_BYTES = 64 * 1024;
const IMAGE_TYPES = ["image/png", "image/webp"];

interface Props {
  level: number;
  levelName: string;
  hubName: string;
  initial: CrestLevelDraft;
  onDone: (draft: CrestLevelDraft) => void;
  onClose: () => void;
}

/** One crest level: drawn in the editor or uploaded as an image
 *  (hub-crest.md). The hub checks it again and resizes the image. */
export function CrestLevelDialog({ level, levelName, hubName, initial, onDone, onClose }: Props) {
  const { t } = useTranslation();
  useCloseOnEscape(onClose);
  const [d, setD] = useState<CrestLevelDraft>(initial);
  const [gradient, setGradient] = useState(initial.colors.length > 1);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<CrestLevelDraft>) => setD((cur) => ({ ...cur, ...patch }));

  const colors = gradient ? [d.colors[0] ?? "#1e3a8a", d.colors[1] ?? "#0ea5e9"] : [d.colors[0] ?? "#1e3a8a"];
  const look = { ...d, colors };
  const preview = {
    hub_url: "",
    hub_name: hubName,
    level,
    level_name: levelName,
    kind: look.kind,
    icon: look.icon || undefined,
    text: look.text || undefined,
    colors,
    image_url: look.imagePreview ?? undefined,
    alt: look.alt || undefined,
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

  const missing =
    d.kind === "editor"
      ? !d.icon && !d.text
      : !d.imagePreview || !d.alt?.trim();

  return (
    <div className="modal-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label={t("hub.admin.crest.edit_level", { level: levelName || t("hub.admin.crest.everyone") })}>
      <FocusTrap>
        <div className="modal badge-dialog crest-dialog" onClick={(e) => e.stopPropagation()}>
          <div className="badge-dialog-head">
            <h3>{t("hub.admin.crest.edit_level", { level: levelName || t("hub.admin.crest.everyone") })}</h3>
            <button type="button" className="btn-ghost" onClick={onClose} aria-label={t("modal.close")}><CloseIcon size={13} /></button>
          </div>

          <div className="crest-dialog-body">
          <div className="profile-tabs" role="tablist">
            {(["editor", "image"] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={d.kind === k} className={`profile-tab${d.kind === k ? " active" : ""}`} onClick={() => set({ kind: k })}>
                {t(`hub.admin.crest.kind.${k}`)}
              </button>
            ))}
          </div>

          {d.kind === "editor" ? (
            <div className="settings-section">
              <label className="settings-label" htmlFor="crest-icon">{t("hub.admin.crest.icon")}</label>
              <input id="crest-icon" value={d.icon ?? ""} maxLength={16} onChange={(e) => set({ icon: e.target.value })} style={{ width: 80 }} />
              <label className="settings-label" htmlFor="crest-text">{t("hub.admin.crest.text", { max: TEXT_MAX })}</label>
              <input id="crest-text" value={d.text ?? ""} maxLength={TEXT_MAX} onChange={(e) => set({ text: e.target.value })} />
              <label className="settings-label">{t("hub.admin.crest.colors")}</label>
              <div className="crest-choice-row">
                <input type="color" aria-label={t("hub.admin.crest.color_1")} value={colors[0]} onChange={(e) => set({ colors: [e.target.value, ...colors.slice(1)] })} />
                {gradient && (
                  <input type="color" aria-label={t("hub.admin.crest.color_2")} value={colors[1]} onChange={(e) => set({ colors: [colors[0], e.target.value] })} />
                )}
                <label className="checkbox-label">
                  <input type="checkbox" checked={gradient} onChange={(e) => setGradient(e.target.checked)} />
                  {t("hub.admin.crest.gradient")}
                </label>
              </div>
            </div>
          ) : (
            <div className="settings-section">
              <p className="muted">{t("hub.admin.crest.image_hint")}</p>
              <input type="file" accept="image/png,image/webp" aria-label={t("hub.admin.crest.image_pick")} onChange={(e) => pickFile(e.target.files?.[0])} />
              <label className="settings-label" htmlFor="crest-alt">{t("hub.admin.crest.alt")}</label>
              <input id="crest-alt" value={d.alt ?? ""} maxLength={ALT_MAX} onChange={(e) => set({ alt: e.target.value })} style={{ width: "100%" }} />
            </div>
          )}

          <div className="settings-section">
            <label className="settings-label">{t("hub.admin.crest.preview")}</label>
            <div className="crest-choice-row">
              <span className="user-name">{t("hub.admin.crest.preview_name")}</span><CrestMark card={false} crest={preview} />
              <span className="user-name">{t("hub.admin.crest.preview_name")}</span><CrestMark card={false} crest={preview} size={24} />
            </div>
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          </div>

          <div className="badge-dialog-foot">
            <button type="button" className="btn-secondary" onClick={onClose}>{t("hub.admin.crest.cancel")}</button>
            <button type="button" className="btn-primary" disabled={missing} onClick={() => onDone({ ...look })}>{t("hub.admin.crest.done")}</button>
          </div>
        </div>
      </FocusTrap>
    </div>
  );
}
