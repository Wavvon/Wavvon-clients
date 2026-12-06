import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FullArchiveSection, type FullArchiveSectionActions } from "../../FullArchiveSection";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";
import { AccountRows, type AccountRowData, type AccountRowActions } from "./AccountRows";

interface Props extends AccountRowActions {
  accounts: AccountRowData[];
  /** The active account has never left this device. */
  needsBackup: boolean;
  recoveryPhrase: string | null;
  /** A paired device holds a subkey: there are no 24 words here to show. */
  phraseHeldElsewhere?: boolean;
  onShowPhrase: () => void;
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
  accounts, needsBackup, recoveryPhrase, phraseHeldElsewhere, onShowPhrase, onAdd, fullArchive, onClearLocalData, accountNotices, ...rowActions
}: Props) {
  const { t } = useTranslation();
  const active = accounts.find((a) => a.active);
  const activeName = active?.label || active?.name || "";

  return (
    <section>
      <h1>{t("settings.menu.user.account")}</h1>
      <p className="st-lead">{t("settings.account.page.lead")}</p>

      {needsBackup && active?.exportable && (
        <div className="st-alert" role="alert">
          <div className="st-alert-text">
            <strong>{t("settings.account.page.alert_title", { name: activeName })}</strong>
            <span>{t("settings.account.page.alert_body")}</span>
          </div>
          <button type="button" className="btn-small btn-primary" onClick={() => rowActions.onExport(active.id)}>
            {t("settings.account.page.alert_button")}
          </button>
        </div>
      )}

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
          <SettingsListRow
            title={t("settings.account.page.phrase_title")}
            description={phraseHeldElsewhere ? t("settings.security.recovery.paired_device") : t("settings.account.page.phrase_desc")}
            extra={recoveryPhrase && !phraseHeldElsewhere ? (
              <div className="recovery-phrase">
                {recoveryPhrase.split(/\s+/).filter(Boolean).map((word, i) => <span key={`${i}-${word}`}>{word}</span>)}
              </div>
            ) : undefined}
          >
            {!phraseHeldElsewhere && (
              <button type="button" className="btn-small" disabled={!!recoveryPhrase} onClick={onShowPhrase}>
                {t("settings.account.page.phrase_button")}
              </button>
            )}
          </SettingsListRow>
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
