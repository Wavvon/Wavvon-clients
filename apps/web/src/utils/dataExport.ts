import type { Conversation, DmMessageFull, HomeHubList, RevocationEntry, SubkeyCert } from "@shared/types";
import type { SavedHub } from "@platform";
import {
  getDmMessages as platformGetDmMessages,
  getHomeHubDesignation as platformGetHomeHubDesignation,
  listConversations as platformListConversations,
  listOwnDevices,
  NoHomeHubError,
  NotOnHomeHubError,
  loadSavedHubs as platformLoadSavedHubs,
  readOwnHomeHubs,
} from "@platform";
import { activeIdentityKeys, loadIdentity as platformLoadIdentity, type IdentityRecord } from "@identity/index";
import { PrefsBlobSync, type PrefsBlobContents } from "@wavvon/sdk";
import {
  ARCHIVE_DOCUMENT_VERSION,
  ARCHIVE_KIND,
  buildDmArchiveConversation,
  type ArchiveDocument,
  type ArchiveIdentity,
  type DmArchiveConversation,
  type LocalPrefsSnapshot,
  deviceThemeStore,
  languagesForArchive,
  themesForArchive,
  type ArchiveLanguage,
  type ArchiveTheme,
} from "@wavvon/ui";
import { loadAllDrafts } from "./drafts";
import { getScoped } from "./accountScope";

export function buildLocalPrefsSnapshot(loadSavedHubs: () => SavedHub[] = platformLoadSavedHubs): LocalPrefsSnapshot {
  // Theme is device-level (shared across every account on this device), so
  // it's read unscoped; the rest are per-account preferences of the
  // identity being archived.
  let theme = "dark";
  try {
    const raw = localStorage.getItem("wavvon:appearance");
    if (raw) theme = (JSON.parse(raw) as { mode?: string }).mode ?? "dark";
  } catch {
    // ignore malformed local state
  }

  let voice_gains: Record<string, number> = {};
  try {
    voice_gains = JSON.parse(getScoped("wavvon.voice_gains") ?? "{}") as Record<string, number>;
  } catch {
    // ignore malformed local state
  }

  return {
    hub_list: loadSavedHubs(),
    theme,
    voice_gains,
    mention_ping_enabled: getScoped("wavvon.mentionPing") !== "0",
    hub_synced: null,
    gap_note: null,
  };
}

export interface ArchiveFetchers {
  loadIdentity: () => Promise<IdentityRecord | null>;
  getHomeHubDesignation: (identityId: string) => Promise<HomeHubList | null>;
  /** The device certs and revocations the home hubs hold; empty with no home hub. */
  listDevices: () => Promise<{ certs: SubkeyCert[]; revocations: RevocationEntry[] }>;
  /** The synced preferences, decrypted with the blob key; null when there are none. */
  readPrefs: () => Promise<PrefsBlobContents | null>;
  listConversations: () => Promise<Conversation[]>;
  getDmMessages: (conversationId: string) => Promise<DmMessageFull[]>;
  loadSavedHubs: () => SavedHub[];
  listThemes: () => Promise<ArchiveTheme[]>;
  listLanguages: () => Promise<ArchiveLanguage[]>;
}

async function listDevices(): Promise<{ certs: SubkeyCert[]; revocations: RevocationEntry[] }> {
  try {
    const list = await listOwnDevices(true);
    return { certs: list.devices.map((d) => d.record.signer_cert), revocations: [] };
  } catch (e) {
    // No home hub, or none reachable from here: there is no device list to export.
    if (e instanceof NoHomeHubError || e instanceof NotOnHomeHubError) return { certs: [], revocations: [] };
    throw e;
  }
}

async function readPrefs(): Promise<PrefsBlobContents | null> {
  const keys = await activeIdentityKeys();
  if (!keys?.blobKey) return null;
  const targets = await readOwnHomeHubs().catch(() => [] as string[]);
  if (!targets.length) return null;
  const pulled = await new PrefsBlobSync({ keys, targets }).pull();
  return pulled?.contents ?? null;
}

export const defaultArchiveFetchers: ArchiveFetchers = {
  loadIdentity: platformLoadIdentity,
  getHomeHubDesignation: platformGetHomeHubDesignation,
  listDevices,
  readPrefs,
  listConversations: platformListConversations,
  getDmMessages: platformGetDmMessages,
  loadSavedHubs: platformLoadSavedHubs,
  listThemes: () => themesForArchive(deviceThemeStore),
  listLanguages: () => languagesForArchive(),
};

export interface AssembleArchiveOptions {
  onProgress?: (done: number, total: number) => void;
}

// Assembles the full personal-axis archive (docs/docs/data-export.md §2-4).
// Any source fetch failure aborts and rejects rather than returning a
// silently-incomplete archive; a 404 designation (no home hub configured) is
// the one expected "empty" case and is handled inside getHomeHubDesignation.
export async function assembleArchive(
  opts: AssembleArchiveOptions = {},
  fetchers: ArchiveFetchers = defaultArchiveFetchers,
): Promise<ArchiveDocument> {
  const record = await fetchers.loadIdentity();
  if (!record) throw new Error("No identity found on this device.");
  // Everything is keyed by the identity id: DMs, the home hub list, devices
  // and the prefs blob (identity-control.md §3).
  const myPubkey = record.id;
  const identity: ArchiveIdentity = { identity_id: record.id, account_label: record.account_label, device_label: record.keys.device_label };

  const designation = await fetchers.getHomeHubDesignation(myPubkey);
  const { certs: subkeyCerts, revocations } = await fetchers.listDevices();
  const hubSyncedPrefs = await fetchers.readPrefs();

  const conversations = await fetchers.listConversations();
  const dms: DmArchiveConversation[] = [];
  opts.onProgress?.(0, conversations.length);
  for (let i = 0; i < conversations.length; i++) {
    const conv = conversations[i];
    const messages = await fetchers.getDmMessages(conv.id);
    dms.push(buildDmArchiveConversation(conv, messages, myPubkey));
    opts.onProgress?.(i + 1, conversations.length);
  }

  const prefs = buildLocalPrefsSnapshot(fetchers.loadSavedHubs);
  if (hubSyncedPrefs) {
    prefs.hub_synced = hubSyncedPrefs;
    prefs.gap_note = null;
  }

  return {
    version: ARCHIVE_DOCUMENT_VERSION,
    kind: ARCHIVE_KIND,
    exported_at: Math.floor(Date.now() / 1000),
    identity,
    home_hubs: { designations: designation ? [designation] : [] },
    devices: { subkey_certs: subkeyCerts, revocations },
    prefs,
    dms,
    themes: await fetchers.listThemes(),
    languages: await fetchers.listLanguages(),
    drafts: loadAllDrafts(),
  };
}
