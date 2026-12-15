import { useTranslation } from "react-i18next";
import { SettingsListRow } from "../settings/SettingsListRow";
import { RowMenu, type RowMenuItem } from "./RowMenu";

interface Props {
  name: string;
  /** "78% · made by you, on 3 December". */
  description: string;
  onEdit: () => void;
  menu: RowMenuItem[];
  disabled?: boolean;
}

/** One language pack in a list: its name, its coverage and origin, Modifica and the ⋯ menu. */
export function LanguagePackRow({ name, description, onEdit, menu, disabled }: Props) {
  const { t } = useTranslation();
  return (
    <SettingsListRow title={name} description={description}>
      <button type="button" className="btn-small" disabled={disabled} onClick={onEdit}>{t("translations.edit")}</button>
      <RowMenu items={menu} label={t("translations.more_for", { name })} />
    </SettingsListRow>
  );
}
