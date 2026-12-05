import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";

export interface PreviewColors {
  bg: string;
  surface: string;
  text: string;
  accent: string;
}

/** A small made-up hub drawn with the colours being edited, so a change shows at once. */
export function ThemePreviewPanel({ colors }: { colors: PreviewColors }) {
  const { t } = useTranslation();
  const style = {
    "--pv-bg": colors.bg,
    "--pv-surface": colors.surface,
    "--pv-text": colors.text,
    "--pv-accent": colors.accent,
  } as CSSProperties;
  return (
    <div className="te-preview" style={style} role="img" aria-label={t("settings.theme.tab.preview")}>
      <div className="te-preview-rail" />
      <div className="te-preview-body">
        <div className="te-preview-pill" />
        <div className="te-preview-msg">{t("settings.themeedit.sample_one")}</div>
        <div className="te-preview-msg">{t("settings.themeedit.sample_two")}</div>
        <span className="te-preview-btn">{t("settings.themeedit.sample_button")}</span>
      </div>
    </div>
  );
}
