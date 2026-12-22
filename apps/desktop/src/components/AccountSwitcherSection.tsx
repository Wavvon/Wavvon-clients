import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { suggestBackupFilename } from "@wavvon/sdk";
import { AccountPage, ExportIdentityModal, IdentityModal, useConfirm, type FullArchiveSectionActions } from "@wavvon/ui";
import { AddIdentityFlow } from "./AddIdentityFlow";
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
import { hubErrorText } from "@wavvon/ui";

// The accounts on this device, drawn by the shared AccountList and wired
// straight into the Rust accounts.rs commands.
interface Props {
  onClearLocalData: () => void;
  canExportArchive: boolean;
  archiveActions: FullArchiveSectionActions;
}

export function AccountSwitcherSection({ onClearLocalData, canExportArchive, archiveActions }: Props) {
  const { t } = useTranslation();
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const exporting = accounts.find((a) => a.id === exportingId);

  // One account as a .wavvon-backup: the identity id, its label and its home
  // hubs. It holds no key: importing it fills in the recovery screen
  // (identity-control-ux.md §9). Rust opens the save dialog and encrypts.
  async function exportBackup(account: AccountSummary, passphrase: string) {
    await invoke("export_account_backup", {
      id: account.id,
      passphrase,
      suggestedName: suggestBackupFilename(account.label || account.id),
      filterName: t("settings.account.identity_backup.file_filter"),
    });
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

  // Removing the master device takes the controller key with it: a warning,
  // never a refused option (identity-control-ux.md §5).
  async function handleRemove(account: AccountSummary) {
    const hint = account.kind === "master"
      ? t("settings.account.accounts.remove_master_warning")
      : t("settings.account.accounts.remove_paired_hint");
    const confirmed = await confirm({
      title: t("settings.account.accounts.remove_title", { label: account.label ?? account.id.slice(0, 12) }),
      body: `${t("settings.account.accounts.remove_body")} ${hint}`,
      confirmLabel: t("settings.account.accounts.remove"),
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

  return (
    <AccountPage
      accounts={accounts.map((a) => ({
        id: a.id,
        label: a.label ?? null,
        name: a.label || a.id.slice(0, 12),
        publicKey: a.id,
        active: a.is_active,
        exportable: true,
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
      fullArchive={{ canExport: canExportArchive, actions: archiveActions }}
      onClearLocalData={onClearLocalData}
      accountNotices={
        <>
          {dialog}
          {error && <p className="error-text">{hubErrorText(error)}</p>}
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
