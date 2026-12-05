import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ActiveAccountOnlyNotice } from "@wavvon/ui";
import { formatPubkey } from "@wavvon/core";
import { AccountsSwitcherSection } from "../AccountsSwitcherSection";
import { switchAccount, SWITCH_BLOCKED_COOLDOWN, type IdentityRecord } from "@identity/index";
import type { PerAccountProps } from "@wavvon/ui";
import { buildFullArchiveActions } from "../../../utils/fullArchiveActions";

interface Props extends PerAccountProps<IdentityRecord> {
  publicKey: string | null;
  recoveryPhrase: string | null;
  onShowRecovery: () => void;
  inVoice: boolean;
  onBackedUp: () => void;
}

// The accounts on this device and their backups, all active-account-scoped.
export function ManageAccountsTab(props: Props) {
  const { t } = useTranslation();
  const archiveActions = useMemo(() => buildFullArchiveActions(t("settings.account.accounts.switch_cooldown")), [t]);

  // switchAccount refuses (voice guard, switch cooldown) rather than always
  // succeeding, so say so instead of silently staying on the old account.
  function switchOrAlert(accountId: string) {
    const refused = switchAccount(accountId, "settings-account");
    if (refused) {
      alert(refused === SWITCH_BLOCKED_COOLDOWN ? t("settings.account.accounts.switch_cooldown") : refused);
    }
  }

  return (
    <>
      {props.managing && props.managing.id !== props.activeId && (
        <ActiveAccountOnlyNotice
          label={props.managing.account_label || formatPubkey(props.managing.id)}
          onSwitch={() => switchOrAlert(props.managing!.id)}
        />
      )}
      <AccountsSwitcherSection
        inVoice={props.inVoice}
        onBackedUp={props.onBackedUp}
        recoveryPhrase={props.recoveryPhrase}
        onShowRecovery={props.onShowRecovery}
        canExportArchive={!!props.publicKey}
        archiveActions={archiveActions}
      />
    </>
  );
}
