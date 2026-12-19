import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FullArchiveSection, type FullArchiveSectionActions } from "../../FullArchiveSection";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";
import { AccountRows, type AccountRowData, type AccountRowActions } from "./AccountRows";

interface Props extends AccountRowActions {
  accounts: AccountRowData[];
  onAdd: () => void;
  fullArchive: { canExport: boolean; actions: FullArchiveSectionActions };
  /** Desktop only: wipes this device's cache. Absent on web, where the row shows disabled with its reason. */
  onClearLocalData?: () => void;
  /** The app's own panels and dialogs for the accounts above: the removal
   *  confirmation, an undo notice, the export and add-account modals. */
  accountNotices?: ReactNode;
}

/** U-Account: the accounts on this device and every way of keeping a copy. */
export function AccountPage({
  accounts, onAdd, fullArchive, onClearLocalData, accountNotices, ...rowActions
}: Props) {
  const { t } = useTranslation();

  return (
    <section>
      <h1>{t("settings.menu.user.account")}</h1>
      <p className="st-lead">{t("settings.account.page.lead")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.account.page.accounts")}</h2>
        <SettingsCard>
          <AccountRows accounts={accounts} {...rowActions} />
          <div className="vs-row">
            <button type="button" className="st-link" onClick={onAdd}>{t("settings.account.page.add")}</button>
          </div>
        </SettingsCard>
        {accountNotices}
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.account.page.backups")}</h2>
        <SettingsCard>
          <FullArchiveSection canExport={fullArchive.canExport} actions={fullArchive.actions} />
          <SettingsListRow
            title={t("settings.account.page.local_title")}
            description={onClearLocalData ? t("settings.account.page.local_desc") : t("settings.account.page.local_web_reason")}
          >
            <button type="button" className="btn-small danger" disabled={!onClearLocalData} onClick={onClearLocalData}>
              {t("settings.account.page.local_button")}
            </button>
          </SettingsListRow>
        </SettingsCard>
      </div>
    </section>
  );
}
