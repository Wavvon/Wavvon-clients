import { useTranslation } from "react-i18next";
import { WIDGET_ALIGNS, WIDGET_BUTTON_PLACES, WIDGET_DENSITIES, WIDGET_SIZE_MAX, WIDGET_SIZE_MIN, WIDGET_THEMES } from "./widgetModel";
import { WidgetNumberInput } from "./WidgetNumberInput";
import type { WidgetInput } from "./widgetModel";

const THEME_LABEL = {
  light: "hub.admin.widgets.theme_light",
  dark: "hub.admin.widgets.theme_dark",
  auto: "hub.admin.widgets.theme_auto",
} as const;
const ALIGN_LABEL = {
  left: "hub.admin.widgets.align_left",
  center: "hub.admin.widgets.align_center",
} as const;
const PLACE_LABEL = {
  below_full: "hub.admin.widgets.place_below_full",
  below_compact: "hub.admin.widgets.place_below_compact",
  header: "hub.admin.widgets.place_header",
} as const;
const DENSITY_LABEL = {
  compact: "hub.admin.widgets.density_compact",
  normal: "hub.admin.widgets.density_normal",
  roomy: "hub.admin.widgets.density_roomy",
} as const;

interface SegProps<T extends string> {
  label: string;
  values: readonly T[];
  value: T;
  text: (v: T) => string;
  reason?: string;
  onChange: (v: T) => void;
}

function Seg<T extends string>({ label, values, value, text, reason, onChange }: SegProps<T>) {
  return (
    <div className="wg-look-item">
      <span className="wg-look-label">{label}</span>
      <div className={`wg-seg${reason ? " disabled" : ""}`} role="radiogroup" aria-label={label} title={reason}>
        {values.map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            className={value === v ? "on" : undefined}
            disabled={!!reason}
            onClick={() => onChange(v)}
          >
            {text(v)}
          </button>
        ))}
      </div>
    </div>
  );
}

interface Props {
  draft: WidgetInput;
  /** Why the layout cannot be changed on this hub; absent when it can. */
  layoutReason?: string;
  onChange: (patch: Partial<WidgetInput>) => void;
}

export function WidgetLookBar({ draft, layoutReason, onChange }: Props) {
  const { t } = useTranslation();
  return (
    <div className="wg-look">
      <Seg label={t("hub.admin.widgets.theme")} values={WIDGET_THEMES} value={draft.theme} text={(v) => t(THEME_LABEL[v])} onChange={(theme) => onChange({ theme })} />
      <Seg label={t("hub.admin.widgets.align")} values={WIDGET_ALIGNS} value={draft.align} text={(v) => t(ALIGN_LABEL[v])} reason={layoutReason} onChange={(align) => onChange({ align })} />
      <Seg label={t("hub.admin.widgets.place")} values={WIDGET_BUTTON_PLACES} value={draft.button_place} text={(v) => t(PLACE_LABEL[v])} reason={layoutReason} onChange={(button_place) => onChange({ button_place })} />
      <Seg label={t("hub.admin.widgets.density")} values={WIDGET_DENSITIES} value={draft.density} text={(v) => t(DENSITY_LABEL[v])} reason={layoutReason} onChange={(density) => onChange({ density })} />
      <div className="wg-look-item">
        <span className="wg-look-label">{t("hub.admin.widgets.size")}</span>
        <span className="wg-size">
          <WidgetNumberInput label={t("hub.admin.widgets.width")} value={draft.width} min={WIDGET_SIZE_MIN} max={WIDGET_SIZE_MAX} onChange={(v) => onChange({ width: v })} />
          <span aria-hidden="true">×</span>
          <WidgetNumberInput label={t("hub.admin.widgets.height")} value={draft.height} min={WIDGET_SIZE_MIN} max={WIDGET_SIZE_MAX} onChange={(v) => onChange({ height: v })} />
        </span>
      </div>
    </div>
  );
}
