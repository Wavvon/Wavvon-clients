import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DEFAULT_BACKGROUND } from "../../../themes/background";
import { extensionOf, isImagePath, type PackageFiles } from "../../../themes/packageFormat";
import type { StoredPackage } from "../../../themes/packageStore";
import { downloadTheme, MAX_BACKGROUND_BYTES, readBaseToken, resolveScheme, type Scheme, type ThemeManifest } from "../../../themes/theme";
import { SettingsCard, SettingsCardRow } from "../voice/SettingsCard";
import { ThemePreviewPanel } from "./ThemePreviewPanel";

export type ThemeField = "colors" | "icons" | "sounds" | "background";
type Pkg = StoredPackage<ThemeManifest>;

interface Props {
  pkg: Pkg;
  mode: "dark" | "light" | "system";
  systemDark: boolean;
  onEdit: (field: ThemeField, pkg: Pkg) => void;
  onDelete: () => void;
}

const COLOR_ROWS: { token: string; label: string }[] = [
  { token: "--bg", label: "settings.themeedit.bg" },
  { token: "--surface", label: "settings.themeedit.surface" },
  { token: "--text", label: "settings.themeedit.text" },
  { token: "--accent", label: "settings.themeedit.accent" },
  { token: "--danger", label: "settings.themeedit.danger" },
];

function without(files: PackageFiles, prefix: string): PackageFiles {
  return Object.fromEntries(Object.entries(files).filter(([p]) => !p.startsWith(prefix)));
}

/** U-Tema: the second level of Aspetto, one theme edited against a live preview. */
export function ThemeEditorPage({ pkg, mode, systemDark, onEdit, onDelete }: Props) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const scheme: Scheme = resolveScheme(pkg.manifest, mode, systemDark);
  const map = pkg.manifest.colors[scheme] ?? {};
  const value = (token: string) => map[token] ?? readBaseToken(token, scheme);
  const hasIcons = Object.keys(pkg.manifest.icons ?? {}).length > 0;
  const hasSounds = Object.keys(pkg.manifest.sounds ?? {}).length > 0;

  function setColor(token: string, v: string) {
    onEdit("colors", { ...pkg, manifest: { ...pkg.manifest, colors: { ...pkg.manifest.colors, [scheme]: { ...map, [token]: v } } } });
  }

  function clearIcons() {
    const { icons: _drop, ...rest } = pkg.manifest;
    onEdit("icons", { ...pkg, manifest: rest, files: without(pkg.files, "icons/") });
  }

  function clearSounds() {
    const { sounds: _drop, ...rest } = pkg.manifest;
    onEdit("sounds", { ...pkg, manifest: rest, files: without(pkg.files, "sounds/") });
  }

  async function onBackground(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const path = `background.${extensionOf(file.name)}`;
    if (!isImagePath(path)) return setError(t("settings.theme.background.not_image"));
    if (file.size > MAX_BACKGROUND_BYTES) return setError(t("settings.theme.background.too_large"));
    setError(null);
    const bg = pkg.manifest.background;
    const files = { ...pkg.files };
    if (bg) delete files[bg.image];
    files[path] = new Uint8Array(await file.arrayBuffer());
    onEdit("background", { ...pkg, manifest: { ...pkg.manifest, background: { ...(bg ?? DEFAULT_BACKGROUND), image: path } }, files });
  }

  return (
    <section>
      <h1>{t("settings.themeedit.title", { name: pkg.manifest.name })}</h1>
      <p>{t("settings.themeedit.subtitle")}</p>

      <div className="te-grid">
        <div>
          <div className="vs-group te-group">
            <h2 className="vs-group-title">{t("settings.theme.tab.colors")}</h2>
            <SettingsCard>
              {COLOR_ROWS.map((r) => {
                const v = value(r.token);
                return (
                  <SettingsCardRow key={r.token} title={t(r.label)} htmlFor={`te-${r.token}`}>
                    <div className="vs-inline">
                      <code className="te-hex">{v}</code>
                      <input id={`te-${r.token}`} type="color" className="te-swatch" value={v.startsWith("#") ? v.slice(0, 7) : "#000000"} onChange={(e) => setColor(r.token, e.target.value)} />
                    </div>
                  </SettingsCardRow>
                );
              })}
            </SettingsCard>
          </div>

          <div className="vs-group te-group">
            <h2 className="vs-group-title">{t("settings.themeedit.other")}</h2>
            <SettingsCard>
              <SettingsCardRow title={t("settings.theme.tab.icons")} htmlFor="te-icons">
                <select id="te-icons" value={hasIcons ? "custom" : ""} onChange={(e) => { if (e.target.value === "") clearIcons(); }}>
                  <option value="">{t("settings.themeedit.icons_thin")}</option>
                  {hasIcons && <option value="custom">{t("settings.themeedit.icons_custom")}</option>}
                </select>
              </SettingsCardRow>
              <SettingsCardRow title={t("settings.theme.tab.sounds")} htmlFor="te-sounds">
                <select id="te-sounds" value={hasSounds ? "custom" : ""} onChange={(e) => { if (e.target.value === "") clearSounds(); }}>
                  <option value="">{t("settings.themeedit.sounds_default")}</option>
                  {hasSounds && <option value="custom">{t("settings.themeedit.sounds_custom")}</option>}
                </select>
              </SettingsCardRow>
              <SettingsCardRow title={t("settings.themeedit.background")}>
                <button type="button" className="btn-small" onClick={() => fileRef.current?.click()}>{t("settings.themeedit.choose")}</button>
              </SettingsCardRow>
            </SettingsCard>
            <input ref={fileRef} type="file" accept=".png,.webp,.jpg,.jpeg,.svg,image/*" hidden onChange={onBackground} aria-label={t("settings.theme.background.pick_aria")} />
            {error && <p role="alert" className="vs-error">{error}</p>}
          </div>
        </div>

        <div className="vs-group te-group">
          <h2 className="vs-group-title">{t("settings.theme.tab.preview")}</h2>
          <ThemePreviewPanel colors={{ bg: value("--bg"), surface: value("--surface"), text: value("--text"), accent: value("--accent") }} />
          <div className="vs-inline te-actions">
            <button type="button" className="btn-small" onClick={() => downloadTheme(pkg)}>{t("settings.theme.export")}</button>
            <button type="button" className="btn-small btn-secondary danger" onClick={onDelete}>{t("settings.themeedit.delete")}</button>
          </div>
        </div>
      </div>
    </section>
  );
}
