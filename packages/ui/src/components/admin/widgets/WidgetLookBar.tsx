import { useTranslation } from "react-i18next";
import { WIDGET_LANGS, WIDGET_SIZE_MAX, WIDGET_SIZE_MIN, WIDGET_THEMES } from "./widgetModel";
import { WidgetNumberInput } from "./WidgetNumberInput";
import type { WidgetInput, WidgetLang } from "./widgetModel";

const THEME_LABEL = {
  light: "hub.admin.widgets.theme_light",
  dark: "hub.admin.widgets.theme_dark",
  auto: "hub.admin.widgets.theme_auto",
} as const;

interface Props {
  draft: WidgetInput;
  langName: (code: WidgetLang) => string;
  onChange: (patch: Partial<WidgetInput>) => void;
}

export function WidgetLookBar({ draft, langName, onChange }: Props) {
  const { t } = useTranslation();
  return (
    <div className="wg-look">
      <div className="wg-seg" role="radiogroup" aria-label={t("hub.admin.widgets.theme")}>
        {WIDGET_THEMES.map((th) => (
          <button
            key={th}
            type="button"
            role="radio"
            aria-checked={draft.theme === th}
            className={draft.theme === th ? "on" : undefined}
            onClick={() => onChange({ theme: th })}
          >
            {t(THEME_LABEL[th])}
          </button>
        ))}
      </div>
      <select aria-label={t("hub.admin.widgets.lang")} value={draft.lang} onChange={(e) => onChange({ lang: e.target.value as WidgetLang })}>
        {WIDGET_LANGS.map((l) => <option key={l} value={l}>{langName(l)}</option>)}
      </select>
      <span className="wg-size">
        <WidgetNumberInput label={t("hub.admin.widgets.width")} value={draft.width} min={WIDGET_SIZE_MIN} max={WIDGET_SIZE_MAX} onChange={(v) => onChange({ width: v })} />
        <span aria-hidden="true">×</span>
        <WidgetNumberInput label={t("hub.admin.widgets.height")} value={draft.height} min={WIDGET_SIZE_MIN} max={WIDGET_SIZE_MAX} onChange={(v) => onChange({ height: v })} />
      </span>
    </div>
  );
}
