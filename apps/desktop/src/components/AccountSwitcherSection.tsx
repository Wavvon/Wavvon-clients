import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { suggestBackupFilename } from "@wavvon/core";
import { AccountPage, ExportIdentityModal, IdentityModal, useConfirm, type FullArchiveSectionActions } from "@wavvon/ui";
import { AddIdentityFlow } from "./AddIdentityFlow";
import { identityNeedsBackup, markIdentityBackedUp } from "../utils/identityBackup";
import { useTranslation } from "react-i18next";
import {
  listAccounts,
  removeAccount,
  renameAccount,
  reorderAccounts,
  switchAccountGuarded,
  currentSwitchBlock,
  SWITCH_BLOCKED_COOLDOWN,
  type AccountSummary,
} from "../accounts/store";

// The accounts on this device, drawn by the shared AccountList and wired
// straight into the Rust accounts.rs commands.
interface Props {
  onBackedUp?: () => void;
  recoveryPhrase: string | null;
  onShowRecovery: () => void;
  onClearLocalData: () => void;
  canExportArchive: boolean;
  archiveActions: FullArchiveSectionActions;
}

export function AccountSwitcherSection({ onBackedUp, recoveryPhrase, onShowRecovery, onClearLocalData, canExportArchive, archiveActions }: Props) {
  const { t } = useTranslation();
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const exporting = accounts.find((a) => a.id === exportingId);

  // Rust opens the save dialog and encrypts: the key never enters the renderer.
  async function exportBackup(account: AccountSummary, passphrase: string) {
    await invoke("export_account_backup", {
      id: account.id,
      passphrase,
      suggestedName: suggestBackupFilename(account.label || account.id),
      filterName: t("settings.account.identity_backup.file_filter"),
    });
    markIdentityBackedUp(account.id);
    onBackedUp?.();
  }

  async function refresh() {
    try {
      setAccounts(await listAccounts());
      setError(null);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleSwitch(id: string) {
    setError(null);
    try {
      const refusal = await switchAccountGuarded(id);
      if (refusal === SWITCH_BLOCKED_COOLDOWN) {
        setError(t("settings.account.accounts.switch_cooldown"));
      } else if (refusal) {
        setError(refusal);
      } else {
        await refresh();
      }
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleRemove(account: AccountSummary) {
    const unsaved = identityNeedsBackup(account);
    const body = unsaved
      ? `${t("settings.account.accounts.remove_unsaved_warning")} ${t("settings.account.accounts.remove_unsaved_save_first")}`
      : `${t("settings.account.accounts.remove_body")} ${t(account.kind === "paired" ? "settings.account.accounts.remove_paired_hint" : "settings.account.accounts.remove_backed_up_hint")}`;
    const confirmed = await confirm({
      title: t("settings.account.accounts.remove_title", { label: account.label ?? account.id.slice(0, 12) }),
      body,
      confirmLabel: t(unsaved ? "settings.account.accounts.remove_anyway" : "settings.account.accounts.remove"),
      danger: true,
    });
    if (!confirmed) return;
    setError(null);
    try {
      await removeAccount(account.id);
      await refresh();
    } catch (e) {
      setError(String(e));
    }
  }

  // Renaming edits in place rather than through a prompt: `window.prompt`
  // is the same untranslatable native chrome `window.confirm` was.
  async function handleRename(account: AccountSummary, next: string) {
    setError(null);
    try {
      await renameAccount(account.id, next);
      await refresh();
    } catch (e) {
      setError(String(e));
    }
  }

  const active = accounts.find((a) => a.is_active);

  return (
    <AccountPage
      accounts={accounts.map((a) => ({
        id: a.id,
        label: a.label ?? null,
        name: a.label || a.id.slice(0, 12),
        publicKey: a.id,
        active: a.is_active,
        exportable: a.kind === "owned",
      }))}
      switchBlockedReason={(() => {
        const block = currentSwitchBlock();
        return block === SWITCH_BLOCKED_COOLDOWN ? t("settings.account.accounts.switch_cooldown") : block;
      })()}
      onSwitch={(id) => void handleSwitch(id)}
      onExport={setExportingId}
      onRename={(id, label) => { const acc = accounts.find((x) => x.id === id); if (acc) void handleRename(acc, label); }}
      onRemove={(id) => { const acc = accounts.find((x) => x.id === id); if (acc) void handleRemove(acc); }}
      onReorder={(ids) => { void reorderAccounts(ids).then(setAccounts).catch((e) => setError(String(e))); }}
      onAdd={() => setAdding(true)}
      needsBackup={identityNeedsBackup(active)}
      recoveryPhrase={recoveryPhrase}
      phraseHeldElsewhere={active?.kind === "paired"}
      onShowPhrase={onShowRecovery}
      fullArchive={{ canExport: canExportArchive, actions: archiveActions }}
      onClearLocalData={onClearLocalData}
      accountNotices={
        <>
          {dialog}
          {error && <p className="error-text">{error}</p>}
          {loading && <p className="muted">{t("modal.loading")}</p>}
          {exporting && (
            <ExportIdentityModal
              label={exporting.label || exporting.id.slice(0, 12)}
              onClose={() => setExportingId(null)}
              onExport={(passphrase) => exportBackup(exporting, passphrase)}
            />
          )}
          {adding && (
            <IdentityModal label={t("identity_setup.add.title")} onClose={() => setAdding(false)}>
              <AddIdentityFlow variant="add" onCancel={() => setAdding(false)} onDone={() => { setAdding(false); void refresh(); }} />
            </IdentityModal>
          )}
        </>
      }
    />
  );
}
