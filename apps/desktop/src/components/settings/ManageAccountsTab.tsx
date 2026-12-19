import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { buildFullArchiveActions } from "../../utils/fullArchiveActions";
import { AccountSwitcherSection } from "../AccountSwitcherSection";

interface Props {
  activeHubUrl: string;
  onClearLocalData: () => void;
}

// The accounts on this device and their backups: the .wavvon-backup (identity
// id, label, home hubs) and the full archive, both written by Rust commands.
export function ManageAccountsTab({ activeHubUrl, onClearLocalData }: Props) {
  const { t } = useTranslation();
  const archiveActions = useMemo(
    () => buildFullArchiveActions(t("settings.account.full_archive.file_filter"), t("settings.account.accounts.switch_cooldown")),
    [t],
  );
  return (
    <AccountSwitcherSection
      onClearLocalData={onClearLocalData}
      canExportArchive={!!activeHubUrl}
      archiveActions={archiveActions}
    />
  );
}
