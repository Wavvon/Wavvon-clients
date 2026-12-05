import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { buildFullArchiveActions } from "../../utils/fullArchiveActions";
import { AccountSwitcherSection } from "../AccountSwitcherSection";

interface Props {
  activeHubUrl: string;
  recoveryPhrase: string | null;
  onShowRecovery: () => void;
  onClearLocalData: () => void;
  onBackedUp: () => void;
}

// The accounts on this device and their backups. The full archive goes through
// Rust commands so the secret key never enters the renderer.
export function ManageAccountsTab({ activeHubUrl, recoveryPhrase, onShowRecovery, onClearLocalData, onBackedUp }: Props) {
  const { t } = useTranslation();
  const archiveActions = useMemo(
    () => buildFullArchiveActions(t("settings.account.full_archive.file_filter"), t("settings.account.accounts.switch_cooldown")),
    [t],
  );
  return (
    <AccountSwitcherSection
      onBackedUp={onBackedUp}
      recoveryPhrase={recoveryPhrase}
      onShowRecovery={onShowRecovery}
      onClearLocalData={onClearLocalData}
      canExportArchive={!!activeHubUrl}
      archiveActions={archiveActions}
    />
  );
}
