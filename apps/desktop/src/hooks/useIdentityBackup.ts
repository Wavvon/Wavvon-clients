import { useEffect, useState } from "react";
import { listAccounts } from "../accounts/store";
import { identityNeedsBackup, markBackupPrompted, wasBackupPrompted } from "../utils/identityBackup";

/** An identity whose phrase was never saved gets a marker on the avatar
 *  menu until it is, and one prompt at its first message (web's
 *  hooks/useIdentityBackup.ts). Recomputed when settings close, the only
 *  place revealing the phrase or exporting a backup happens. */
export function useIdentityBackup(accountId: string | null, showSettings: boolean) {
  const [backupNeeded, setBackupNeeded] = useState(false);
  const [showBackupPrompt, setShowBackupPrompt] = useState(false);

  useEffect(() => {
    listAccounts()
      .then((rs) => setBackupNeeded(identityNeedsBackup(rs.find((r) => r.id === accountId))))
      .catch(() => { /* no marker */ });
  }, [accountId, showSettings]);

  function handleOwnMessageSent() {
    if (wasBackupPrompted(accountId)) return;
    listAccounts().then((rs) => {
      if (!identityNeedsBackup(rs.find((r) => r.id === accountId)) || wasBackupPrompted(accountId)) return;
      markBackupPrompted(accountId);
      setShowBackupPrompt(true);
    }).catch(() => { /* asked next time */ });
  }

  return { backupNeeded, showBackupPrompt, setShowBackupPrompt, handleOwnMessageSent };
}
