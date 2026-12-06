import { invoke } from "@tauri-apps/api/core";
import type { Hub } from "../types";
import { BADGES_EARNED_CAP, BADGES_HIDE_CAP, readHubBadges, withProgramNames, type HubProfileSnapshot, type MyCertification, type ProfileDraftFields, type ProfileEditorActions } from "@wavvon/ui";
import { fetchWithTimeout } from "./fetchWithTimeout";

// Desktop's platform wiring for the shared ProfileEditorSection
// (packages/ui). Mirrors web's @platform/commands/myProfile.ts + the /me
// PATCH shape, backed by admin.rs's hub-parameterized get_user_profile /
// update_my_profile_on_hub commands instead of stored fetch sessions.
//
// The default profile is per-account now (settings-ia.md §7 fix):
// local_store.rs's get_profile/save_profile split `default_profile` into
// the active account's own file (accounts::active_default_profile_path())
// while `theme` stays in the device-global profile.json. get_profile/
// save_profile still always resolve against whichever account is active on
// the Rust side, so managing a *non-active* account's default profile from
// here isn't possible yet — same active-account-only limitation as
// Devices/Privacy (settings-ia.md §7, by design, not a missing prop).

export const NO_HUB_SESSION = "NO_HUB_SESSION";

interface LocalProfileFile {
  default_profile?: ProfileDraftFields | null;
  theme?: string | null;
}

let cachedDefaultProfile: ProfileDraftFields | null = null;

export async function loadDefaultProfileAsync(): Promise<ProfileDraftFields | null> {
  const file = await invoke<LocalProfileFile>("get_profile");
  cachedDefaultProfile = file.default_profile ?? null;
  return cachedDefaultProfile;
}

// Synchronous read for the ProfileEditorActions contract (mirrors web's
// localStorage-backed loadDefaultProfile). Desktop's real source of truth is
// the async Tauri call above; callers should invoke loadDefaultProfileAsync
// once up front (SettingsPage does, on mount) so this cache is warm.
function loadDefaultProfileSync(): ProfileDraftFields | null {
  return cachedDefaultProfile;
}

async function saveDefaultProfileAsync(profile: ProfileDraftFields): Promise<void> {
  const current = await invoke<LocalProfileFile>("get_profile");
  cachedDefaultProfile = profile;
  await invoke("save_profile", { profile: { ...current, default_profile: profile } });
}

const FOLLOWS_KEY = "wavvon.profileFollowsDefault";

// Namespaces the key under the given account, mirroring web's
// `wavvon:acct:<id>:*` convention (apps/web/src/utils/accountScope.ts) —
// desktop's account id (AccountSummary.id) plays the same role as web's
// pubkey there.
function scopedKey(key: string, accountId?: string | null): string {
  return accountId ? `wavvon:acct:${accountId}:${key}` : key;
}

function loadFollowsDefault(accountId?: string | null): string[] {
  try {
    const raw = localStorage.getItem(scopedKey(FOLLOWS_KEY, accountId));
    if (!raw) return [];
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveFollowsDefault(hubIds: string[], accountId?: string | null): void {
  try {
    localStorage.setItem(scopedKey(FOLLOWS_KEY, accountId), JSON.stringify(hubIds));
  } catch {
    /* storage unavailable */
  }
}

interface RawHubProfile {
  display_name?: string | null;
  avatar?: string | null;
  bio?: string | null;
  pronouns?: string | null;
  status_message?: string | null;
  activities?: string | null;
  accent_color?: string | null;
  name_color?: string | null;
  cover?: string | null;
  favorite_hubs?: ProfileDraftFields["favorite_hubs"];
  show_hubs?: boolean;
  badges?: { id: string; label: string; hidden?: boolean; icon?: string | null; program_pubkey?: string | null }[] | string[];
  birthday?: string | null;
}

export function shapeHubProfile(raw: RawHubProfile, hidesBadges: boolean, listsEarned = false): HubProfileSnapshot {
  return {
    display_name: raw.display_name ?? "",
    avatar: raw.avatar ?? null,
    bio: raw.bio ?? null,
    pronouns: raw.pronouns ?? null,
    status_message: raw.status_message ?? null,
    activities: raw.activities ?? null,
    accent_color: raw.accent_color ?? null,
    name_color: raw.name_color ?? null,
    cover: raw.cover ?? null,
    favorite_hubs: raw.favorite_hubs ?? [],
    show_hubs: raw.show_hubs ?? false,
    ...readHubBadges(raw.badges, hidesBadges),
    hides_badges: hidesBadges,
    lists_earned_badges: listsEarned,
    birthday: raw.birthday ?? null,
  };
}

// Unknown reads as unsupported: the card then keeps the older behaviour.
async function hubCapabilities(hubUrl: string): Promise<string[]> {
  try {
    const info = (await (await fetchWithTimeout(`${hubUrl.replace(/\/+$/, "")}/info`)).json()) as { capabilities?: string[] };
    return info.capabilities ?? [];
  } catch {
    return [];
  }
}

export function buildProfileEditorActions(hubs: Hub[]): ProfileEditorActions {
  function hubUrlFor(hubId: string): string {
    return hubs.find((h) => h.hub_id === hubId)?.hub_url ?? hubId;
  }

  return {
    async getMyProfileOnHub(hubId, pubkey) {
      const hubUrl = hubUrlFor(hubId);
      // The profile's name color is the one others see (a colored role
      // overrides it); the card edits the member's own, which only /me holds.
      const [raw, own, caps] = await Promise.all([
        invoke<RawHubProfile>("get_user_profile", { hubUrl, pubkey }),
        invoke<{ name_color?: string | null }>("get_me_on_hub", { hubUrl }),
        hubCapabilities(hubUrl),
      ]);
      const p = shapeHubProfile(
        { ...raw, name_color: own.name_color ?? null },
        caps.includes(BADGES_HIDE_CAP),
        caps.includes(BADGES_EARNED_CAP),
      );
      const badges = await withProgramNames(p.badges, () => invoke<{ pubkey: string; name: string }[]>("list_apps", { hubUrl }));
      return { ...p, badges };
    },
    async updateMyProfileOnHub(hubId, profile) {
      await invoke("update_my_profile_on_hub", {
        hubUrl: hubUrlFor(hubId),
        profile: {
          display_name: profile.display_name,
          avatar: profile.avatar ?? "",
          bio: profile.bio ?? "",
          pronouns: profile.pronouns ?? "",
          status_message: profile.status_message ?? "",
          activities: profile.activities ?? "",
          accent_color: profile.accent_color ?? "",
          name_color: profile.name_color ?? "",
          cover: profile.cover ?? "",
          favorite_hubs: profile.favorite_hubs,
          show_hubs: profile.show_hubs,
          birthday: profile.birthday ?? "",
          ...(profile.hidden_badges ? { hidden_badges: profile.hidden_badges } : {}),
        },
      });
    },
    noHubSessionError: NO_HUB_SESSION,
    loadDefaultProfile: () => loadDefaultProfileSync(),
    saveDefaultProfile: (profile) => { void saveDefaultProfileAsync(profile); },
    loadFollowsDefault: (accountId) => loadFollowsDefault(accountId),
    saveFollowsDefault: (hubIds, accountId) => saveFollowsDefault(hubIds, accountId),
    listMyCertifications: () => invoke<MyCertification[]>("fetch_my_certs"),
    // A hub that predates alliance discovery never sends the field, which
    // hides the switch.
    async loadFindableByAllies(hubId) {
      const me = await invoke<{ findable_by_allies?: boolean }>("get_me_on_hub", { hubUrl: hubUrlFor(hubId) });
      return me.findable_by_allies ?? null;
    },
    // Turning it on also hands the hubs the signed home-hub list an ally looks
    // this member up by; a paired device cannot sign one, and the switch still goes.
    async saveFindableByAllies(hubId, value) {
      if (value) {
        const list = await invoke<{ hubs: string[] } | null>("get_home_hub_list").catch(() => null);
        if (list) await invoke("set_home_hub_list", { urls: list.hubs }).catch(() => {});
      }
      await invoke("update_my_profile_on_hub", { hubUrl: hubUrlFor(hubId), profile: { findable_by_allies: value } });
    },
    // A hub without the widget never sends the field, which hides the switch.
    async loadWidgetHidden(hubId) {
      const me = await invoke<{ widget_hidden?: boolean }>("get_me_on_hub", { hubUrl: hubUrlFor(hubId) });
      return me.widget_hidden ?? null;
    },
    async saveWidgetHidden(hubId, value) {
      await invoke("update_my_profile_on_hub", { hubUrl: hubUrlFor(hubId), profile: { widget_hidden: value } });
    },
  };
}
