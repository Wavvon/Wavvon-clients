import { getScoped, setScoped } from "./accountScope";
import { DEFAULT_PROFILE_KEY } from "./profiles";

// Which local settings follow the identity rather than the machine.
//
// The rule: a setting is synced when it expresses a *choice about yourself*
// (how the app looks and sounds, what you want to be told about, who you'd
// rather not hear from). It is NOT synced when it names something physical
// about this machine — a microphone id means nothing on your phone — or when
// it is scratch state: unsent drafts, window geometry, ratchet sessions,
// session tokens, which account is currently switched in.
//
// The list is the only thing to maintain: values are carried as the raw
// strings localStorage already holds, so adding a setting here is the whole
// change. See docs/docs/multi-device.md for the blob this rides in.
interface SyncedKey {
  key: string;
  /** Namespaced under the active account by accountScope (most settings are). */
  scoped: boolean;
  /** What an unset key means. A pull that brings exactly this value is not a
   *  change: a change reloads the page at startup. */
  unset?: string;
}

// The unscoped keys below are device-global, shared by every account
// on this machine — with two identities in one browser, whichever one syncs
// last wins the theme. Scope them per-account if that ever bites; today they
// already behave that way locally.
// The hub list is the one value not taken as last-writer-wins on a pull: see
// mergeSavedHubs. A plain union would bring back a hub removed on another
// device, so the merge remembers which hubs were already shared at the last
// sync and keeps only the ones joined here since.
export const SYNCED_KEYS: SyncedKey[] = [
  { key: "wavvon:saved_hubs", scoped: true },
  { key: "wavvon:appearance", scoped: false },
  { key: "wavvon_language", scoped: false },
  { key: "wavvon.audio_profile", scoped: false },
  { key: "wavvon.ptt", scoped: false },
  { key: "wavvon.keybinds", scoped: false },
  { key: "wavvon.mentionPing", scoped: true },
  { key: "wavvon.voiceSounds", scoped: true },
  { key: "wavvon.presence", scoped: true },
  { key: "wavvon.voice_gains", scoped: true },
  { key: "wavvon.notifyMode.hub", scoped: true },
  { key: "wavvon.notifyMode.channel", scoped: true },
  { key: "wavvon.notifyMuteUntil", scoped: true },
  { key: "wavvon.pinnedChannels", scoped: true },
  { key: "wavvon.collapsedCategories", scoped: true },
  { key: "wavvon.hideSilenced", scoped: true },
  { key: "wavvon.hideBirthdays", scoped: true, unset: "false" },
  { key: "wavvon.crest", scoped: true },
  // The card for all hubs, pictures included.
  { key: DEFAULT_PROFILE_KEY, scoped: true },
  { key: "wavvon.hubTrust", scoped: true },
  { key: "wavvon.statusColours", scoped: true },
  { key: "wavvon.hubLayout", scoped: true },
  { key: "wavvon.savedMessages", scoped: true },
  // Labels and "where will you keep it?" of each recovery guardian: used for
  // the same-place warnings only (identity-control-ux.md §3).
  { key: "wavvon.recoveryGuardians", scoped: true },
  // Friends asked to be a guardian and their verified acceptances, and how
  // this identity answered others (decisions.md, "A guardian invitation is a
  // direct message").
  { key: "wavvon.guardianInvites", scoped: true },
  { key: "wavvon.guardianAnswers", scoped: true },
  // The highest recovery policy sequence seen: a hub that left the home hubs
  // keeps an older policy, and a policy signed there must not go back.
  { key: "wavvon.recoveryPolicySeq", scoped: true },
];

function read(k: SyncedKey): string | null {
  try {
    return k.scoped ? getScoped(k.key) : localStorage.getItem(k.key);
  } catch {
    return null;
  }
}

function write(k: SyncedKey, value: string): void {
  try {
    if (k.scoped) setScoped(k.key, value);
    else localStorage.setItem(k.key, value);
  } catch {
    // storage unavailable — nothing to do
  }
}

/** Snapshot of every synced setting that has a value. Unset keys are omitted
 *  rather than sent as null, so a device that never touched a setting does
 *  not overwrite another device's choice with "no opinion". */
export function collectSyncedSettings(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of SYNCED_KEYS) {
    const v = read(k);
    if (v !== null) out[k.key] = v;
  }
  return out;
}

// Per setting, a fingerprint of the value the home hubs and this browser last
// agreed on. A local value that no longer matches was changed here and has not
// arrived yet: it is pushed, and a pull does not undo it. An unscoped setting
// is agreed on per browser, like the setting itself.
const AGREED = "wavvon:prefs_agreed";

function fingerprint(s: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${s.length}:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

function readAgreed(scoped: boolean): Record<string, string> | null {
  try {
    const raw = scoped ? getScoped(AGREED) : localStorage.getItem(AGREED);
    return raw ? (JSON.parse(raw) as Record<string, string>) : null;
  } catch {
    return null;
  }
}

/** The home hubs hold these values now. */
export function markAgreed(settings: Record<string, string>): void {
  for (const scoped of [true, false]) {
    const agreed = readAgreed(scoped) ?? {};
    for (const k of SYNCED_KEYS) {
      const value = settings[k.key];
      if (k.scoped === scoped && typeof value === "string") agreed[k.key] = fingerprint(value);
    }
    try {
      if (scoped) setScoped(AGREED, JSON.stringify(agreed));
      else localStorage.setItem(AGREED, JSON.stringify(agreed));
    } catch {
      // storage unavailable: everything reads as unsent, and is sent again
    }
  }
}

/** False until this account's first pull or push here: the home hubs win then. */
export function everAgreed(): boolean {
  return readAgreed(true) !== null;
}

/** The settings changed here that the home hubs do not have yet. */
export function unsentSettings(): Record<string, string> {
  const agreed = { ...readAgreed(true), ...readAgreed(false) };
  return Object.fromEntries(Object.entries(collectSyncedSettings()).filter(([key, value]) => agreed[key] !== fingerprint(value)));
}

/** What to push over `remote`: only what changed here, so a value another
 *  device sent meanwhile stays, and what the hubs never had. */
export function settingsToPush(remote: Record<string, string>, unsent: Record<string, string>): Record<string, string> {
  const next = { ...collectSyncedSettings(), ...remote, ...unsent };
  if (unsent[SAVED_HUBS] && remote[SAVED_HUBS]) {
    next[SAVED_HUBS] = mergeSavedHubs(unsent[SAVED_HUBS], remote[SAVED_HUBS], readSyncedHubIds());
  }
  return next;
}

/** Write a pulled snapshot into local storage, except what changed here and is
 *  still to be sent. Returns true if anything
 *  actually changed — the caller uses that to decide whether a reload is
 *  needed (language and theme are read once at boot) and, because it is false
 *  in the steady state, it cannot loop. Keys absent from the snapshot are left
 *  alone: this merges, it never clears. */
export function applySyncedSettings(settings: Record<string, string>): boolean {
  let changed = false;
  const unsent = everAgreed() ? unsentSettings() : {};
  const agreed: Record<string, string> = {};
  for (const k of SYNCED_KEYS) {
    let incoming = settings[k.key];
    if (typeof incoming !== "string") continue;
    if (k.key in unsent && k.key !== SAVED_HUBS) continue;
    agreed[k.key] = incoming;
    if (k.key === SAVED_HUBS) {
      const remoteRaw = incoming;
      incoming = mergeSavedHubs(read(k), remoteRaw, readSyncedHubIds());
      writeSyncedHubIds(hubIds(remoteRaw));
    }
    if ((read(k) ?? k.unset ?? null) === incoming) continue;
    write(k, incoming);
    changed = true;
  }
  markAgreed(agreed);
  return changed;
}

const SAVED_HUBS = "wavvon:saved_hubs";
// The hub ids the shared list held at the last pull or successful push. Not
// synced itself: it is this browser's memory of what the others have seen.
const SYNCED_HUB_IDS = "wavvon:saved_hubs_synced";

function hubIds(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try {
    const list = JSON.parse(raw) as { hub_id: string }[];
    return Array.isArray(list) ? list.map((h) => h.hub_id) : null;
  } catch {
    return null;
  }
}

function readSyncedHubIds(): string[] | null {
  try {
    const raw = getScoped(SYNCED_HUB_IDS);
    return raw ? (JSON.parse(raw) as string[]) : null;
  } catch {
    return null;
  }
}

function writeSyncedHubIds(ids: string[] | null): void {
  if (!ids) return;
  try {
    setScoped(SYNCED_HUB_IDS, JSON.stringify(ids));
  } catch {
    // storage unavailable — the next merge treats every local hub as new
  }
}

/** Call after a push the hubs accepted: the list it carried is now what the
 *  other devices will pull. */
export function markSavedHubsSynced(settings: Record<string, string>): void {
  writeSyncedHubIds(hubIds(settings[SAVED_HUBS]));
}

/** A three-way merge of the hub list. The pulled list wins, plus any hub this
 *  browser joined since it last synced: a new device's first hub (#686) must
 *  not vanish because the others never heard of it, and the next push carries
 *  it. A local hub the shared list held at the last sync and no longer does was
 *  removed on another device, so it is dropped rather than pushed back, and a
 *  shared hub no longer held here was removed here.
 *  `syncedIds` null (this browser never synced) keeps every local-only hub. */
export function mergeSavedHubs(localRaw: string | null, remoteRaw: string, syncedIds: string[] | null): string {
  try {
    const remote = JSON.parse(remoteRaw) as { hub_id: string }[];
    const local = localRaw ? (JSON.parse(localRaw) as { hub_id: string }[]) : [];
    if (!Array.isArray(remote) || !Array.isArray(local)) return remoteRaw;
    const known = new Set(remote.map((h) => h.hub_id));
    const seen = new Set(syncedIds ?? []);
    const removedHere = new Set(localRaw ? [...seen].filter((id) => !local.some((h) => h.hub_id === id)) : []);
    const extra = local.filter((h) => !known.has(h.hub_id) && !seen.has(h.hub_id));
    if (!extra.length && !remote.some((h) => removedHere.has(h.hub_id))) return remoteRaw;
    return JSON.stringify([...remote.filter((h) => !removedHere.has(h.hub_id)), ...extra]);
  } catch {
    return remoteRaw;
  }
}
