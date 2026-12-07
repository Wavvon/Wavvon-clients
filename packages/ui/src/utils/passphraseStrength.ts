export type PassphraseStrength = "weak" | "fair" | "strong";

// Shared by every passphrase-protected export flow (identity backup, full
// archive, identity-creation backup) so the same input reads the same
// strength everywhere.
export function passphraseStrength(p: string): PassphraseStrength {
  if (p.length < 8) return "weak";
  if (p.length < 14) return "fair";
  return "strong";
}

export const PASSPHRASE_STRENGTH_KEY = {
  weak: "settings.account.full_archive.strength_weak",
  fair: "settings.account.full_archive.strength_fair",
  strong: "settings.account.full_archive.strength_strong",
} as const satisfies Record<PassphraseStrength, string>;
