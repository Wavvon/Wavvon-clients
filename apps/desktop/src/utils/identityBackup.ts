// Whether an account's key has been taken off this machine — the phrase
// revealed, or an encrypted `.wavvon-backup` exported.
//
// Device-local on purpose, the same reasoning as the web client's copy
// (`apps/web/src/utils/identityBackup.ts`): the flag says something about
// *this* machine, so it must not ride a prefs blob that syncs. A paired
// device holds a subkey it could never reveal a phrase for, and a second
// install therefore asks again — which is the right answer, because each
// install holds its own copy of nothing.
//
// Keyed by the account id from the Rust registry, since desktop is
// multi-account and the answer differs per identity.
import type { AccountSummary } from "../accounts/store";

const KEY = "wavvon.identity_backed_up";

function read(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function isIdentityBackedUp(accountId: string | null | undefined): boolean {
  if (!accountId) return true; // nothing to nag about yet
  return read()[accountId] === true;
}

// The one condition behind every backup marker (settings tab, banner). A
// paired account has no phrase of its own to save, so it never needs one.
export function identityNeedsBackup(account: AccountSummary | null | undefined): boolean {
  return !!account && account.kind === "owned" && !isIdentityBackedUp(account.id);
}

export function markIdentityBackedUp(accountId: string | null | undefined): void {
  if (!accountId) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [accountId]: true }));
  } catch {
    // Storage unavailable: the nudge reappears, which is the safe direction.
  }
}

// Separate from the flag above so "already asked" outlives "still unsaved":
// the prompt fires once, at the first message, and after that the marker on
// the avatar menu is the only reminder (same as web).
const PROMPTED_KEY = "wavvon.identity_backup_prompted";

function readPrompted(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(PROMPTED_KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function wasBackupPrompted(accountId: string | null | undefined): boolean {
  if (!accountId) return true;
  return readPrompted()[accountId] === true;
}

export function markBackupPrompted(accountId: string | null | undefined): void {
  if (!accountId) return;
  try {
    localStorage.setItem(PROMPTED_KEY, JSON.stringify({ ...readPrompted(), [accountId]: true }));
  } catch {
    // Storage unavailable: asking again is the safe direction.
  }
}
