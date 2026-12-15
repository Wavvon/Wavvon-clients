import { useTranslation } from "react-i18next";
import { readBaseToken, type Scheme, type ThemeManifest } from "../../../themes/theme";
import { RowMenu, type RowMenuItem } from "../../translations/RowMenu";

export interface TileColors {
  rail: string;
  side: string;
  main: string;
}

export interface TileTheme {
  id: string;
  name: string;
  colors: TileColors;
  inUse?: boolean;
  /** Own themes and the hub's: a pencil and a ⋯ menu. Scuro and Chiaro are starting points only. */
  editable?: boolean;
}

const TOKENS = { rail: "--bg-sunken", side: "--bg-elevated", main: "--bg" } as const;

export function builtinColors(scheme: Scheme): TileColors {
  return { rail: readBaseToken(TOKENS.rail, scheme), side: readBaseToken(TOKENS.side, scheme), main: readBaseToken(TOKENS.main, scheme) };
}

export function manifestColors(manifest: Pick<ThemeManifest, "colors">, scheme: Scheme): TileColors {
  const map = manifest.colors[scheme] ?? manifest.colors.dark ?? manifest.colors.light ?? {};
  const used: Scheme = manifest.colors[scheme] ? scheme : manifest.colors.dark ? "dark" : "light";
  return {
    rail: map[TOKENS.rail] ?? readBaseToken(TOKENS.rail, used),
    side: map[TOKENS.side] ?? readBaseToken(TOKENS.side, used),
    main: map[TOKENS.main] ?? readBaseToken(TOKENS.main, used),
  };
}

function PenIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

interface Props {
  tiles: TileTheme[];
  /** Picking a tile wears it; without it the previews are plain pictures (the hub's own themes). */
  onPick?: (id: string) => void;
  onEdit: (id: string) => void;
  menu: (id: string) => RowMenuItem[];
  onNew: () => void;
}

/** The theme tiles of a collection: the themes, each with a pencil and a ⋯ menu where it is editable, and "+ Nuovo tema". */
export function ThemeTiles({ tiles, onPick, onEdit, menu, onNew }: Props) {
  const { t } = useTranslation();
  const preview = (th: TileTheme) => (
    <span className="theme-tile-preview">
      <span className="theme-tile-rail" style={{ background: th.colors.rail }} />
      <span className="theme-tile-side" style={{ background: th.colors.side }} />
      <span className="theme-tile-main" style={{ background: th.colors.main }} />
    </span>
  );
  const label = (th: TileTheme) => (
    <span className="theme-tile-label">
      {th.name}
      {th.inUse && <span className="theme-tile-use">{t("settings.appearance.in_use")}</span>}
    </span>
  );
  return (
    <div className="theme-tiles">
        {tiles.map((th) => (
          <div key={th.id} className={`theme-tile${th.inUse ? " selected" : ""}`}>
            {onPick ? (
              <button type="button" className="theme-tile-pick" aria-pressed={!!th.inUse} onClick={() => onPick(th.id)}>
                {preview(th)}
                {label(th)}
              </button>
            ) : (
              <div className="theme-tile-pick">
                {preview(th)}
                {label(th)}
              </div>
            )}
            {th.editable && (
              <>
                <button type="button" className="theme-tile-pen" aria-label={t("settings.appearance.edit_theme", { name: th.name })} onClick={() => onEdit(th.id)}>
                  <PenIcon />
                </button>
                <div className="theme-tile-more">
                  <RowMenu items={menu(th.id)} label={t("settings.appearance.more_for", { name: th.name })} />
                </div>
              </>
            )}
          </div>
        ))}
        <button type="button" className="theme-tile-new" onClick={onNew}>{t("settings.appearance.new_theme")}</button>
    </div>
  );
}
