import type { TFunction } from "i18next";
import type { GuardianKind } from "../../identityTypes";
import { askConfirm } from "../ConfirmDialog";
import type { RecoverySetupActions, SetupState } from "./RecoverySetupWizard";

// A recovery setup not signed yet, per identity. It outlives the settings page
// it was started on, and only that: a recovery phrase among the guardians is
// in memory alone, so nothing here is written down.

export type WizardStart = { start: "hubs" | "simple" | "guardians"; openKind?: GuardianKind; drop?: string; extend?: string };

interface RecoveryDraft {
  wizard: WizardStart;
  state: SetupState;
  /** The very actions it was started with: they hold the new guardians' secrets. */
  actions: RecoverySetupActions;
}

const drafts = new Map<string, RecoveryDraft>();
const listeners = new Set<() => void>();

const askBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();

export const recoveryDraft = (identityId: string) => drafts.get(identityId);

export function setRecoveryDraft(identityId: string, draft: RecoveryDraft | null): void {
  const before = drafts.size;
  if (draft) drafts.set(identityId, draft);
  else drafts.delete(identityId);
  if ((drafts.size > 0) === (before > 0)) return;
  if (drafts.size > 0) window.addEventListener("beforeunload", askBeforeUnload);
  else window.removeEventListener("beforeunload", askBeforeUnload);
  listeners.forEach((l) => l());
}

export const hasRecoveryDraft = () => drafts.size > 0;

/** For the desktop window, whose closing `beforeunload` does not see. */
export function onRecoveryDraft(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Closing the settings with a setup not signed: true when it may go on. The
 *  setup stays where it is until the app closes. */
export async function mayCloseSettings(t: TFunction): Promise<boolean> {
  return !hasRecoveryDraft() || askConfirm({
    title: t("identity.wizard.leave.title"),
    body: t("identity.wizard.leave.settings"),
    confirmLabel: t("identity.wizard.leave.close"),
  });
}

/** Quitting with a setup not signed, which loses it. */
export async function mayQuit(t: TFunction): Promise<boolean> {
  return !hasRecoveryDraft() || askConfirm({
    title: t("identity.wizard.leave.title"),
    body: t("identity.wizard.leave.quit"),
    confirmLabel: t("identity.wizard.leave.quit_confirm"),
    danger: true,
  });
}
