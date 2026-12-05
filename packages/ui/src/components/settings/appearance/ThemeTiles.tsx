import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { readBaseToken, type Scheme, type ThemeManifest } from "../../../themes/theme";
import type { StoredPackage } from "../../../themes/packageStore";

export interface TileTheme {
  id: string;
  name: string;
  bg: string;
  accent: string;
}

export function builtinTile(scheme: Scheme): { bg: string; accent: string } {
  return { bg: readBaseToken("--bg", scheme), accent: readBaseToken("--accent", scheme) };
}

export function packageTile(pkg: StoredPackage<ThemeManifest>, scheme: Scheme): TileTheme {
  const colors = pkg.manifest.colors[scheme] ?? pkg.manifest.colors.dark ?? pkg.manifest.colors.light ?? {};
  return {
    id: pkg.id,
    name: pkg.manifest.name,
    bg: colors["--bg"] ?? readBaseToken("--bg", scheme),
    accent: colors["--accent"] ?? readBaseToken("--accent", scheme),
  };
}

interface Props {
  /** "dark", "light" or an installed theme's id; empty while following the system. */
  selected: string;
  custom: TileTheme[];
  onSelect: (key: string) => void;
  onEdit: (id: string) => void;
  onCreate: () => void;
  onInstall: (bytes: Uint8Array) => Promise<void>;
}

/** The theme tiles of Aspetto: the two built-in looks, the installed themes, and the dashed tile that makes or installs one. */
export function ThemeTiles({ selected, custom, onSelect, onEdit, onCreate, onInstall }: Props) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const builtin: TileTheme[] = (["dark", "light"] as const).map((s) => ({
    id: s,
    name: t(`settings.theme.mode.${s}`),
    ...builtinTile(s),
  }));

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      await onInstall(new Uint8Array(await file.arrayBuffer()));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("settings.theme.invalid"));
    }
  }

  const tile = (th: TileTheme, editable: boolean) => {
    const inUse = th.id === selected;
    return (
      <button
        key={th.id}
        type="button"
        className={`theme-tile${inUse ? " selected" : ""}`}
        aria-pressed={inUse}
        title={editable && inUse ? t("settings.appearance.tile_edit") : undefined}
        onClick={() => (editable && inUse ? onEdit(th.id) : onSelect(th.id))}
      >
        <span className="theme-tile-swatch" style={{ background: th.bg }}>
          <span className="theme-tile-bar" style={{ background: th.accent }} />
        </span>
        <span className="theme-tile-label">
          <span>{th.name}</span>
          {inUse && <span className="theme-tile-use">{t("settings.appearance.in_use")}</span>}
        </span>
      </button>
    );
  };

  return (
    <>
      <div className="theme-tiles">
        {builtin.map((th) => tile(th, false))}
        {custom.map((th) => tile(th, true))}
        <div className="theme-tile theme-tile-new">
          <button type="button" className="pc-link" onClick={onCreate}>{t("settings.appearance.new_theme")}</button>
          <button type="button" className="theme-tile-install" onClick={() => fileRef.current?.click()}>{t("settings.appearance.install_theme")}</button>
        </div>
      </div>
      <input ref={fileRef} type="file" accept=".wavvontheme,application/zip" hidden onChange={onFile} aria-label={t("settings.theme.install_aria")} />
      {error && <p role="alert" className="vs-error">{error}</p>}
    </>
  );
}
