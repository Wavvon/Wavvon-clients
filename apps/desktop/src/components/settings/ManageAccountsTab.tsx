
import { useTranslation } from "react-i18next";
import {
  FullArchiveSection,
  IdentityBackupSection,
  SettingRow,
} from "@wavvon/ui";
import type { AccountSummary } from "../../accounts/store";
import { buildFullArchiveActions } from "../../utils/fullArchiveActions";
import { identityNeedsBackup } from "../../utils/identityBackup";
import { AccountSwitcherSection } from "../AccountSwitcherSection";

interface Props {
  activeHubUrl: string;
  accounts: AccountSummary[];
  recoveryPhrase: string | null;
  onShowRecovery: () => void;
  onClearLocalData: () => void;
  onBackedUp: () => void;
}

// The accounts on this device and their backups: the switcher table, recovery
// phrase + identity backup and full archive (shared components, going through
// Rust commands so the secret key never enters the renderer), and the local
// data of this device.
export function ManageAccountsTab({ activeHubUrl, accounts, recoveryPhrase, onShowRecovery, onClearLocalData, onBackedUp }: Props) {
  const { t } = useTranslation();

  return (
    <section>
      <h1>{t("settings.menu.user.account")}</h1>
      <AccountSwitcherSection onBackedUp={onBackedUp} />
      <IdentityBackupSection
        recoveryPhrase={recoveryPhrase}
        onRevealPhrase={onShowRecovery}
        needsBackup={identityNeedsBackup(accounts.find((a) => a.is_active))}
      />
      <FullArchiveSection
        canExport={!!activeHubUrl}
        actions={buildFullArchiveActions(t("settings.account.full_archive.file_filter"), t("settings.account.accounts.switch_cooldown"))}
      />
      <SettingRow
        title={t("settings.account.local_data.label")}
        state={t("settings.account.local_data.state")}
      >
        <p className="muted">{t("settings.account.local_data.hint")}</p>
        <button className="btn-small danger" onClick={onClearLocalData}>
          {t("settings.account.local_data.button")}
        </button>
      </SettingRow>
    </section>
  );
}
