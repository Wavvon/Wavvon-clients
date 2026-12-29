import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";

const REPO = "https://github.com/Wavvon";
const LICENSE_URL = "https://www.gnu.org/licenses/agpl-3.0.html";

// The four the page leads with, then what the old help page already answered.
const FAQ_KEYS = [
  "home_hub",
  "other_device",
  "hub_trust",
  "no_voice",
  "identity_home",
  "browser_wipe",
  "secure_account",
  "same_client",
  "invite_landing",
  "operator_sees",
  "lost_everything",
] as const;

// Proper names, not translated. The libraries both clients ship; desktop
// passes its native audio stack through `extraCredits`.
const CREDITS = ["React", "i18next", "@noble / @scure", "DOMPurify", "marked", "dnd-kit", "MediaPipe", "IBM Plex"];

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

interface Props {
  version: string;
  /** Where this client keeps the key: a browser's storage or an installed app's. */
  place: "browser" | "app";
  extraCredits?: string[];
}

/** U-Aiuto: search the help, the frequent questions, and what this build is. */
export function HelpPage({ version, place, extraCredits = [] }: Props) {
  const { t } = useTranslation();
  // The installed app has no browser to clear: its own wording for the two
  // answers about where the key lives (#937).
  const keys = FAQ_KEYS.map((k) => (place === "app" && k === "browser_wipe" ? "app_wipe" : k));
  const answer = (k: string) =>
    t(place === "app" && k === "identity_home" ? "settings.help.faq.identity_home.a_app" : `settings.help.faq.${k}.a`);
  const [query, setQuery] = useState("");
  const [credits, setCredits] = useState(false);
  const words = fold(query).split(/\s+/).filter(Boolean);
  const shown = keys.filter((k) => {
    const hay = fold(`${t(`settings.help.faq.${k}.q`)} ${answer(k)}`);
    return words.every((w) => hay.includes(w));
  });

  return (
    <section>
      <h1>{t("settings.menu.user.help")}</h1>
      <input
        type="search"
        className="st-help-search"
        value={query}
        placeholder={t("settings.help.page.search")}
        aria-label={t("settings.help.page.search")}
        onChange={(e) => setQuery(e.target.value)}
      />

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.help.page.faq")}</h2>
        <SettingsCard>
          {shown.length === 0 && <p className="md-empty">{t("settings.help.page.none")}</p>}
          {shown.map((k) => (
            <details key={k} className="st-faq">
              <summary>{t(`settings.help.faq.${k}.q`)}</summary>
              <p className="st-faq-answer">{answer(k)}</p>
            </details>
          ))}
        </SettingsCard>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.help.page.about")}</h2>
        <SettingsCard>
          <SettingsListRow title={t("settings.help.page.about_title")} description={t("settings.help.page.about_text")} />
          <SettingsListRow title={t("settings.help.page.version")}>
            <span className="st-value-mono">{version}</span>
          </SettingsListRow>
          <SettingsListRow title={t("settings.help.page.license")} description={t("settings.help.page.license_name")}>
            <a className="st-link" href={LICENSE_URL} target="_blank" rel="noreferrer">{t("settings.help.page.read")}</a>
          </SettingsListRow>
          <SettingsListRow title={t("settings.help.page.source")}>
            <a className="st-link" href={`${REPO}/Wavvon-clients`} target="_blank" rel="noreferrer">{t("settings.help.page.github")}</a>
          </SettingsListRow>
          <SettingsListRow title={t("settings.help.page.server")}>
            <a className="st-link" href={`${REPO}/Wavvon-server`} target="_blank" rel="noreferrer">{t("settings.help.page.github")}</a>
          </SettingsListRow>
          <SettingsListRow title={t("settings.help.page.docs")}>
            <a className="st-link" href={`${REPO}/Wavvon-docs`} target="_blank" rel="noreferrer">{t("settings.help.page.github")}</a>
          </SettingsListRow>
          <SettingsListRow title={t("settings.help.page.directory")}>
            <a className="st-link" href={`${REPO}/Wavvon-discovery`} target="_blank" rel="noreferrer">{t("settings.help.page.github")}</a>
          </SettingsListRow>
          <SettingsListRow
            title={<button type="button" className="st-name-toggle" aria-expanded={credits} onClick={() => setCredits((v) => !v)}>{t("settings.help.page.credits")}</button>}
            description={t("settings.help.page.credits_desc")}
            extra={credits ? <p className="muted">{[...CREDITS, ...extraCredits].join(" · ")}</p> : undefined}
          >
            <button type="button" className="st-link" aria-label={t("settings.help.page.credits")} onClick={() => setCredits((v) => !v)}>›</button>
          </SettingsListRow>
        </SettingsCard>
      </div>
    </section>
  );
}
