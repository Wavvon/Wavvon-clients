import { useTranslation } from "react-i18next";
import { fixContrast, hoverOf, pressedOf, rgbToHex } from "../../themes/colorMath";
import { parseColor } from "../../themes/contrast";
import type { Scheme } from "../../themes/theme";
import { composeRgba, splitRgba } from "../../themes/themeTokens";
import {
  contrastRows, counterpart, HOVER_TOKEN, RADIUS_MAX_PX, RADIUS_MIN_PX, radiusPx, shadowLevel, type ShadowLevel,
} from "../../themes/themeRoles";
import { ColorPicker } from "./ColorPicker";
import { PopoverShell } from "./PopoverShell";
import { CONTRAST_LABEL, ROLE_LABEL, SHADOW_LABEL } from "./themeLabels";

const SHADOWS: ShadowLevel[] = ["none", "medium", "strong"];

export function hexOf(value: string): string {
  return rgbToHex(parseColor(value) ?? [0, 0, 0]);
}

/** A colour written over `old` keeps old's transparency, so ring and overlay stay translucent. */
export function writeColor(old: string, hex: string): string {
  const { alpha } = splitRgba(old);
  return alpha < 1 ? composeRgba(hex, alpha) : hex;
}

interface Props {
  title: string;
  place: string;
  roles: string[];
  scheme: Scheme;
  usage: Map<string, number>;
  /** The colour a token has in the theme being edited, its own or the built-in one. */
  resolve: (token: string) => string;
  /** The theme's own values for this scheme: a role in it is set, one outside it is the built-in. */
  map: Record<string, string>;
  selected: string | null;
  onSelect: (role: string | null) => void;
  onRole: (role: string, value: string) => void;
  onResetRole: (role: string) => void;
  onResetAll: (roles: string[]) => void;
  onShadow: (level: ShadowLevel) => void;
  onRadius: (px: number) => void;
  onClose: () => void;
}

/** A part's colours as theme roles; picking one opens the picker in place. */
export function RolePopover(p: Props) {
  const { t, i18n } = useTranslation();
  const palette = [...new Set(Object.keys(p.map).filter((k) => !k.startsWith("--shadow") && !k.startsWith("--skin")).map((k) => hexOf(p.resolve(k))))].slice(0, 6);
  const level = shadowLevel(p.map, p.scheme);
  const ratio = (n: number | null) => (n === null ? "" : n.toLocaleString(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

  function row(role: string) {
    const value = p.resolve(role);
    const open = p.selected === role;
    const count = p.usage.get(role) ?? 0;
    const head = (
      <button type="button" className="te-role" aria-expanded={open} onClick={() => p.onSelect(open ? null : role)}>
        <span className="te-sw" style={{ background: value }} />
        <span className="te-role-name">{t(ROLE_LABEL[role])}</span>
        <span className={`te-hint${open ? " te-hint-on" : ""}`}>{open ? t("themeeditor.role.dotted", { count }) : t("themeeditor.role.places", { count })}</span>
        <span className="te-mono">{hexOf(value)}</span>
      </button>
    );
    if (!open) return <div key={role}>{head}</div>;
    const rows = contrastRows(role, p.resolve);
    const failing = rows.filter((r) => !r.ok).map((r) => p.resolve(counterpart(r.place, role)));
    const fix = failing.length ? fixContrast(value, failing) : null;
    const hover = HOVER_TOKEN[role] ? hoverOf(value, p.scheme) : null;
    const pressed = HOVER_TOKEN[role] ? pressedOf(value, p.scheme) : null;
    return (
      <div key={role} className="te-role-open">
        {head}
        <ColorPicker value={hexOf(value)} palette={palette} onChange={(hex) => p.onRole(role, writeColor(value, hex))} />
        {rows.length > 0 && <span className="te-label">{t("themeeditor.contrast.title")}</span>}
        {rows.map(({ place, ratio: r, ok }) => {
          return (
            <span key={place.id} className="te-contrast">
              <span>{t(CONTRAST_LABEL[place.id])}</span>
              <span className={ok ? "te-ok" : "te-warn"}>
                {ok ? `${ratio(r)} ✓` : `${ratio(r)} ⚠ `}
                {!ok && fix && (
                  <button type="button" className="te-fix" onClick={() => p.onRole(role, writeColor(value, fix.color))}>
                    {t(fix.direction === "lighten" ? "themeeditor.contrast.lighten" : "themeeditor.contrast.darken")}
                  </button>
                )}
              </span>
            </span>
          );
        })}
        {hover && pressed && (
          <span className="te-derived">
            {t("themeeditor.derived.title")}
            <span className="te-swatch-small" style={{ background: hover }} />{t("themeeditor.derived.hover")}
            <span className="te-swatch-small" style={{ background: pressed }} />{t("themeeditor.derived.pressed")}
          </span>
        )}
        {role in p.map && <button type="button" className="te-link" onClick={() => p.onResetRole(role)}>{t("themeeditor.role.reset")}</button>}
      </div>
    );
  }

  return (
    <PopoverShell title={p.title} place={p.place} onClose={p.onClose}>
      <span className="te-note">{t("themeeditor.role.note")}</span>
      {p.roles.map(row)}
      <div className="te-line">
        <span>{t("themeeditor.shadow.label")}</span>
        <span className="te-seg" role="radiogroup" aria-label={t("themeeditor.shadow.label")}>
          {SHADOWS.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={level === s} className={level === s ? "on" : undefined} onClick={() => p.onShadow(s)}>{t(SHADOW_LABEL[s])}</button>
          ))}
        </span>
      </div>
      <label className="te-line">
        <span>{t("themeeditor.radius.label")}</span>
        <input type="range" className="te-range" min={RADIUS_MIN_PX} max={RADIUS_MAX_PX} step={1} value={radiusPx(p.map)} onChange={(e) => p.onRadius(Number(e.target.value))} />
        <span className="te-mono">{radiusPx(p.map)}px</span>
      </label>
      <button type="button" className="te-link" onClick={() => p.onResetAll(p.roles)}>{t("themeeditor.role.reset_all")}</button>
    </PopoverShell>
  );
}
