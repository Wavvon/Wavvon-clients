import { useTranslation } from "react-i18next";
import type { HubThemeActions } from "../../themes/hubTheme";
import type { HubLanguagesInfo } from "../../languages/hubLanguages";
import { LockedGroup } from "../settings/LockedGroup";
import { HubLanguagesCard } from "./HubLanguagesCard";
import { HubThemesCard } from "./HubThemesCard";

/** The hub's language packs (`hub.languages`,
 *  language-packs.md §3). Owner only. */
export interface HubLanguagesActions {
  list: () => Promise<HubLanguagesInfo>;
  /** Stores a package; a pack with the same code is replaced. */
  upload: (bytes: Uint8Array) => Promise<void>;
  /** The package behind a hash (`GET /hub/languages/{sha256}`). */
  fetch: (sha256: string) => Promise<Uint8Array>;
  remove: (sha256: string) => Promise<void>;
}

/** H-TemaLingue: the theme and the language packs the hub offers whoever comes in. */
export function HubThemeLanguagesPage({ theme, themeReason, languages, languagesReason, clientVersion }: {
  theme?: HubThemeActions;
  /** Why there is no `theme`; the card is then shown greyed with it. */
  themeReason?: string;
  languages?: HubLanguagesActions;
  /** Why there is no `languages`; the card is then shown greyed with it. */
  languagesReason?: string;
  /** The client's own version, recorded on the translations made here. */
  clientVersion: string;
}) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t("settings.menu.hub.theme")}</h1>
      <p className="st-lead">{t("hub.admin.look.lead")}</p>
      {theme
        ? <HubThemesCard actions={theme} />
        : <LockedGroup title={t("hub.admin.look.theme_section")} reason={themeReason ?? ""} />}
      {languages
        ? <HubLanguagesCard actions={languages} clientVersion={clientVersion} />
        : <LockedGroup title={t("hub.admin.look.language_section")} reason={languagesReason ?? ""} />}
    </section>
  );
}
