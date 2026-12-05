import { useTranslation } from "react-i18next";
import { ActiveAccountOnlyNotice, FullArchiveSection, IdentityBackupSection } from "@wavvon/ui";
import { formatPubkey } from "@wavvon/core";
import { AccountsSwitcherSection } from "../AccountsSwitcherSection";
import {
  switchAccount,
  SWITCH_BLOCKED_COOLDOWN,
  holdsMasterSeed,
  type IdentityRecord,
} from "@identity/index";
import type { PerAccountProps } from "@wavvon/ui";
import { identityNeedsBackup } from "../../../utils/identityBackup";
import { buildFullArchiveActions } from "../../../utils/fullArchiveActions";

interface Props extends PerAccountProps<IdentityRecord> {
  publicKey: string | null;
  recoveryPhrase: string | null;
  onShowRecovery: () => void;
  inVoice: boolean;
  onBackedUp: () => void;
}

// The accounts on this device and their backups: the switcher table
// (create/switch/remove/rename/reorder), recovery phrase + identity backup
// (unified shared component, settings-ia.md §4a) and the full archive, all
// active-account-scoped.
export function ManageAccountsTab(props: Props) {
  const { t } = useTranslation();
  const activeRecord = props.accounts?.find((a) => a.id === props.activeId);
  const activeIsPaired = activeRecord ? !holdsMasterSeed(activeRecord) : false;

  // switchAccount refuses (voice guard, switch cooldown) rather than always
  // succeeding — the import already went through by this point, so surface
  // the refusal via alert() rather than silently staying on the old account.
  function switchOrAlert(accountId: string) {
    const refused = switchAccount(accountId, "settings-account");
    if (refused) {
      alert(refused === SWITCH_BLOCKED_COOLDOWN ? t("settings.account.accounts.switch_cooldown") : refused);
    }
  }

  return (
    <section>
      <h1 style={{ marginBottom: 20 }}>{t("settings.menu.user.account")}</h1>
      <AccountsSwitcherSection inVoice={props.inVoice} onBackedUp={props.onBackedUp} />
      {props.managing && props.managing.id !== props.activeId && (
        <ActiveAccountOnlyNotice
          label={props.managing.account_label || formatPubkey(props.managing.id)}
          onSwitch={() => switchOrAlert(props.managing!.id)}
        />
      )}
      <IdentityBackupSection
        recoveryPhrase={props.recoveryPhrase}
        onRevealPhrase={props.onShowRecovery}
        needsBackup={identityNeedsBackup(activeRecord)}
        phraseHeldElsewhere={activeIsPaired}
      />
      <FullArchiveSection canExport={!!props.publicKey} actions={buildFullArchiveActions(t("settings.account.accounts.switch_cooldown"))} />
    </section>
  );
}
