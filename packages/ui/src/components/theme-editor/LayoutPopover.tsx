import { useTranslation } from "react-i18next";
import { LAYOUT_KEYS, LAYOUT_OPTIONS } from "../../themes/layout";
import type { ThemePackage } from "../../themes/theme";
import { setLayoutKey } from "../../themes/themeDraft";
import { PopoverShell } from "./PopoverShell";
import { CHIP_LABEL, LAYOUT_LABEL, LAYOUT_VALUE_LABEL } from "./themeLabels";

interface Props {
  pkg: ThemePackage;
  onChange: (pkg: ThemePackage) => void;
  onClose: () => void;
}

/** "Layout predefinito": the layout this theme suggests; the user's own choices still win. Not in the drawings; built in the colours popover style. */
export function LayoutPopover({ pkg, onChange, onClose }: Props) {
  const { t } = useTranslation();
  return (
    <PopoverShell title={t(CHIP_LABEL.layout)} place="chips" onClose={onClose}>
      <span className="te-note">{t("themeeditor.layout.note")}</span>
      {LAYOUT_KEYS.map((key) => (
        <label key={key} className="te-line">
          <span>{t(LAYOUT_LABEL[key])}</span>
          <select value={pkg.manifest.layout?.[key] ?? ""} onChange={(e) => onChange(setLayoutKey(pkg, key, e.target.value || null))}>
            <option value="">{t("themeeditor.layout.unset")}</option>
            {LAYOUT_OPTIONS[key].map((v) => <option key={v} value={v}>{t(LAYOUT_VALUE_LABEL[`${key}_${v}`])}</option>)}
          </select>
        </label>
      ))}
    </PopoverShell>
  );
}
