import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BG_FITS, type BackgroundFit } from "../../themes/background";
import { extensionOf, isImagePath } from "../../themes/packageFormat";
import { MAX_BACKGROUND_BYTES, type ThemePackage } from "../../themes/theme";
import { removeBackground, setBackgroundField, setBackgroundImage } from "../../themes/themeDraft";
import { PopoverShell } from "./PopoverShell";
import { BACKGROUND_LABEL, CHIP_LABEL, FIT_LABEL } from "./themeLabels";
import { hubErrorText } from "../../utils/hubErrorText";

interface Props {
  pkg: ThemePackage;
  onChange: (pkg: ThemePackage) => void;
  onClose: () => void;
}

/** "Sfondo": the image behind the panels and how it is drawn. Not in the drawings; built in the colours popover style. */
export function BackgroundPopover({ pkg, onChange, onClose }: Props) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bg = pkg.manifest.background;

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const path = `background.${extensionOf(file.name)}`;
    if (!isImagePath(path)) return setError(t("settings.theme.background.not_image"));
    if (file.size > MAX_BACKGROUND_BYTES) return setError(t("settings.theme.background.too_large"));
    setError(null);
    onChange(setBackgroundImage(pkg, path, new Uint8Array(await file.arrayBuffer())));
  }

  const slider = (key: "dim" | "panel_opacity" | "blur", min: number, max: number, step: number, format: (n: number) => string) => (
    <label className="te-line">
      <span>{t(BACKGROUND_LABEL[key])}</span>
      <input type="range" className="te-range" disabled={!bg} min={min} max={max} step={step} value={bg?.[key] ?? min} onChange={(e) => onChange(setBackgroundField(pkg, key, Number(e.target.value)))} />
      <span className="te-mono">{format(bg?.[key] ?? min)}</span>
    </label>
  );

  return (
    <PopoverShell title={t(CHIP_LABEL.background)} place="chips" onClose={onClose}>
      <div className="te-line">
        <span>{t("themeeditor.background.image")}</span>
        <button type="button" className="btn-small" onClick={() => fileRef.current?.click()}>{t(bg ? "themeeditor.background.change" : "themeeditor.background.choose")}</button>
      </div>
      <label className="te-line">
        <span>{t("themeeditor.background.fit")}</span>
        <select disabled={!bg} value={bg?.fit ?? "cover"} onChange={(e) => onChange(setBackgroundField(pkg, "fit", e.target.value as BackgroundFit))}>
          {BG_FITS.map((f) => <option key={f} value={f}>{t(FIT_LABEL[f])}</option>)}
        </select>
      </label>
      {slider("dim", 0, 0.9, 0.05, (n) => `${Math.round(n * 100)}%`)}
      {slider("panel_opacity", 0.6, 1, 0.05, (n) => `${Math.round(n * 100)}%`)}
      {slider("blur", 0, 20, 1, (n) => `${n}px`)}
      <button type="button" className="te-link te-danger" disabled={!bg} onClick={() => onChange(removeBackground(pkg))}>{t("themeeditor.background.remove")}</button>
      {error && <p role="alert" className="te-error">{hubErrorText(error)}</p>}
      <input ref={fileRef} type="file" accept=".png,.webp,.jpg,.jpeg,.svg,image/*" hidden onChange={pick} aria-label={t("settings.theme.background.pick_aria")} />
    </PopoverShell>
  );
}
