import { useTranslation } from "react-i18next";
import type { LanguageOption } from "@wavvon/i18n";
import { SettingsCard, SettingsCardRow } from "../voice/SettingsCard";
import { Switch } from "../Switch";
import { LanguageCard } from "./LanguageCard";
import type { RowMenuItem } from "../../translations/RowMenu";
import { ThemeTiles, type TileTheme } from "./ThemeTiles";
import { StatusColoursCard } from "./StatusColoursCard";
import type { StatusColours } from "../../../themes/statusColours";

export type MemberListChoice = "" | "left" | "hidden";

export interface AppearanceValues {
  tile: string;
  hubThemes: boolean;
  memberList: MemberListChoice;
  volume: number;
  bursts: boolean;
  language: string;
  /** Synced, unlike the rest of the page: it follows the identity. */
  statusColours: StatusColours;
}

interface Props {
  values: AppearanceValues;
  patch: (p: Partial<AppearanceValues>) => void;
  languages: LanguageOption[];
  onPackInstalled: (id: string) => void;
  onPackRemoved: (id: string) => void;
  clientVersion: string;
  tiles: TileTheme[];
  onEditTheme: (id: string) => void;
  themeMenu: (id: string) => RowMenuItem[];
  onNewTheme: () => void;
  /** Absent where the directory is not configured; the link is then inert. */
  onBrowse?: () => void;
  onBrowseLanguages?: () => void;
}

const MEMBER_LISTS: MemberListChoice[] = ["", "left", "hidden"];

/** U-Aspetto: language, themes as tiles, sounds and animations. */
export function AppearancePage({
  values, patch, languages, onPackInstalled, onPackRemoved, clientVersion, tiles, onEditTheme, themeMenu, onNewTheme, onBrowse, onBrowseLanguages,
}: Props) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t("settings.menu.user.appearance")}</h1>
      <p>{t("settings.page.device_only")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.language.label")}</h2>
        <LanguageCard
          options={languages}
          value={values.language}
          onChange={(language) => patch({ language })}
          onInstalled={onPackInstalled}
          onRemoved={onPackRemoved}
          clientVersion={clientVersion}
          onBrowse={onBrowseLanguages}
        />
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.theme.label")}</h2>
        <ThemeTiles
          tiles={tiles.map((th) => ({ ...th, inUse: th.id === values.tile }))}
          onPick={(tile) => patch({ tile })}
          onEdit={onEditTheme}
          menu={themeMenu}
          onNew={onNewTheme}
        />
        <SettingsCard className="vs-card-spaced">
          <SettingsCardRow title={t("settings.theme.hub_themes")} description={t("settings.appearance.hub_themes_hint")} htmlFor="appearance-hub-themes">
            <Switch id="appearance-hub-themes" label={t("settings.theme.hub_themes")} checked={values.hubThemes} onChange={(hubThemes) => patch({ hubThemes })} />
          </SettingsCardRow>
          <SettingsCardRow title={t("settings.appearance.layout")} description={t("settings.appearance.layout_hint")} htmlFor="appearance-layout">
            <select id="appearance-layout" value={values.memberList} onChange={(e) => patch({ memberList: e.target.value as MemberListChoice })}>
              {MEMBER_LISTS.map((m) => <option key={m} value={m}>{t(`settings.appearance.layout.${m || "classic"}`)}</option>)}
            </select>
          </SettingsCardRow>
          <SettingsCardRow title={t("settings.appearance.others_themes")} description={onBrowse ? undefined : t("directory.unavailable")}>
            <button type="button" className="pc-link" disabled={!onBrowse} onClick={onBrowse}>{t("settings.appearance.browse")}</button>
          </SettingsCardRow>
        </SettingsCard>
      </div>

      <StatusColoursCard value={values.statusColours} onChange={(statusColours) => patch({ statusColours })} />

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.appearance.sounds_group")}</h2>
        <SettingsCard>
          <SettingsCardRow title={t("settings.appearance.volume")} htmlFor="appearance-volume">
            <input id="appearance-volume" type="range" className="vs-range" min={0} max={1} step={0.05} value={values.volume} onChange={(e) => patch({ volume: parseFloat(e.target.value) })} />
          </SettingsCardRow>
          <SettingsCardRow title={t("settings.soundboard_bursts.label")} htmlFor="appearance-bursts">
            <Switch id="appearance-bursts" label={t("settings.soundboard_bursts.label")} checked={values.bursts} onChange={(bursts) => patch({ bursts })} />
          </SettingsCardRow>
        </SettingsCard>
      </div>
    </section>
  );
}
