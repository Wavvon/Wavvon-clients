import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsCard, SettingsCardRow } from "../voice/SettingsCard";
import { parseColor } from "../../../themes/contrast";
import { rgbToHex } from "../../../themes/colorMath";
import type { Scheme } from "../../../themes/theme";
import {
  mergeWarnings, PALETTES, STATUS_TOKENS, withCustom,
  type Deficiency, type Palette, type StatusColours, type StatusToken,
} from "../../../themes/statusColours";

const DEFICIENCY_LABEL: Record<Deficiency, string> = {
  protan: "settings.status_colours.deficiency.protan",
  deutan: "settings.status_colours.deficiency.deutan",
  tritan: "settings.status_colours.deficiency.tritan",
};

interface Props {
  value: StatusColours;
  onChange: (next: StatusColours) => void;
}

const TOKEN_LABEL: Record<StatusToken, string> = {
  "--success": "settings.status_colours.token.success",
  "--warning": "settings.status_colours.token.warning",
  "--danger": "settings.status_colours.token.danger",
  "--status-online": "settings.status_colours.token.online",
  "--status-away": "settings.status_colours.token.away",
  "--status-dnd": "settings.status_colours.token.dnd",
  "--trusted": "settings.status_colours.token.trusted",
  "--distrusted": "settings.status_colours.token.distrusted",
};

const PALETTE_LABEL: Record<Palette, string> = {
  theme: "settings.status_colours.palette.theme",
  redgreen: "settings.status_colours.palette.redgreen",
  blueyellow: "settings.status_colours.palette.blueyellow",
};

function currentScheme(): Scheme {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

/** The colour a token ends up as on screen, through theme, palette and custom layers. */
function resolved(token: StatusToken): string {
  if (typeof document === "undefined") return "#000000";
  const rgb = parseColor(getComputedStyle(document.documentElement).getPropertyValue(token));
  return rgb ? rgbToHex(rgb) : "#000000";
}

/** Appearance › Colour vision: a palette for a colour-vision deficiency, and
 *  the user's own colour for each state, over whichever theme is on. */
export function StatusColoursCard({ value, onChange }: Props) {
  const { t } = useTranslation();
  const [customizing, setCustomizing] = useState(false);
  const scheme = currentScheme();
  const custom = value.custom[scheme];
  const warnings = mergeWarnings(resolved);

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("settings.status_colours.title")}</h2>
      <p className="st-lead">{t("settings.status_colours.lead")}</p>
      <SettingsCard>
        <SettingsCardRow title={t("settings.status_colours.palette")} htmlFor="status-palette">
          <select id="status-palette" value={value.palette} onChange={(e) => onChange({ ...value, palette: e.target.value as Palette })}>
            {PALETTES.map((p) => <option key={p} value={p}>{t(PALETTE_LABEL[p])}</option>)}
          </select>
        </SettingsCardRow>
        <div className="vs-row sc-sample" aria-hidden="true">
          <span className="sc-sample-item"><span className="user-status-dot status-online" /> {t("presence.online")}</span>
          <span className="sc-sample-item"><span className="user-status-dot status-away" /> {t("presence.away")}</span>
          <span className="sc-sample-item"><span className="user-status-dot status-dnd" /> {t("presence.dnd")}</span>
          <span className="role-badge badge-trusted">{t(TOKEN_LABEL["--trusted"])}</span>
          <span className="role-badge badge-distrusted">{t(TOKEN_LABEL["--distrusted"])}</span>
        </div>
        {warnings.length > 0 && (
          <ul className="sc-warnings">
            {warnings.map((w) => (
              <li key={`${w.a}${w.b}${w.deficiency}`}>
                {t("settings.status_colours.merge_warning", {
                  a: t(TOKEN_LABEL[w.a]),
                  b: t(TOKEN_LABEL[w.b]),
                  who: t(DEFICIENCY_LABEL[w.deficiency]),
                })}
              </li>
            ))}
          </ul>
        )}
        <SettingsCardRow
          title={t("settings.status_colours.customize")}
          description={t(scheme === "dark" ? "settings.status_colours.customize_hint_dark" : "settings.status_colours.customize_hint_light")}
        >
          <button type="button" className="btn-secondary btn-small" aria-expanded={customizing} onClick={() => setCustomizing((c) => !c)}>
            {t(customizing ? "settings.status_colours.customize_close" : "settings.status_colours.customize_open")}
          </button>
        </SettingsCardRow>
        {customizing && STATUS_TOKENS.map((token) => (
          <SettingsCardRow key={token} title={t(TOKEN_LABEL[token])} htmlFor={`status-colour-${token}`}>
            <span className="sc-pick">
              <input
                id={`status-colour-${token}`}
                type="color"
                value={custom[token] ?? resolved(token)}
                onChange={(e) => onChange(withCustom(value, scheme, token, e.target.value))}
              />
              <button type="button" className="btn-small" disabled={!custom[token]} onClick={() => onChange(withCustom(value, scheme, token, null))}>
                {t("settings.status_colours.reset")}
              </button>
            </span>
          </SettingsCardRow>
        ))}
      </SettingsCard>
    </div>
  );
}
