import type { components } from "@wavvon/sdk";
import { hubCall } from "../http";
import { activeHubCapabilities } from "../session";
import { fetchAllPages, LIST_CURSOR_CAP, LIST_MAX_PAGES, LIST_PAGE_SIZE, pageQuery } from "./paged";

// --- Lobby (admin) ---

export type PendingUser = components["schemas"]["PendingUser"];

export async function setLobbySettings(lobbyEnabled: boolean, welcomeMd?: string): Promise<void> {
  await hubCall((rest) =>
    rest.PATCH("/admin/settings/lobby", { body: { lobby_enabled: lobbyEnabled, welcome_md: welcomeMd } }),
  );
}

// Approval queue: users awaiting admission (require_approval hubs).
export async function listPendingUsers(): Promise<PendingUser[]> {
  return fetchAllPages<PendingUser>({
    capabilities: activeHubCapabilities(),
    capability: LIST_CURSOR_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (u) => u.public_key,
    fetchPage: async (params) =>
      (await hubCall((rest) => rest.GET("/hub/pending", { params: { query: pageQuery(params) } }))) as PendingUser[],
    label: "listPendingUsers",
  });
}

export async function approvePendingUser(pubkey: string): Promise<void> {
  await hubCall((rest) => rest.POST("/hub/pending/{pubkey}/approve", { params: { path: { pubkey } } }));
}

// --- Anti-spam challenge (admin, write-only: there is no GET for these) ---

export type ChallengeMode = "off" | "click" | "puzzle" | "both";
export type ChallengeDifficulty = "easy" | "medium";

type EntrySettingsRead = { lobby_enabled?: boolean; challenge_difficulty?: ChallengeDifficulty };
type EntryInfoRead = { challenge_mode?: ChallengeMode };

export async function setChallengeSettings(
  mode: ChallengeMode,
  difficulty: ChallengeDifficulty,
): Promise<void> {
  await hubCall((rest) =>
    rest.PATCH("/admin/settings/challenge", { body: { challenge_mode: mode, challenge_difficulty: difficulty } }),
  );
}

/** On a hub with `settings.readback`: the lobby switch and the anti-spam game as stored. */
export async function getEntrySettings(): Promise<{
  lobby_enabled?: boolean;
  challenge_mode?: ChallengeMode;
  challenge_difficulty?: ChallengeDifficulty;
}> {
  const [settings, info] = await Promise.all([
    hubCall((rest) => rest.GET("/hub/settings")).then((r) => r as EntrySettingsRead),
    hubCall((rest) => rest.GET("/info")).then((r) => r as EntryInfoRead),
  ]);
  return { lobby_enabled: settings.lobby_enabled, challenge_difficulty: settings.challenge_difficulty, challenge_mode: info.challenge_mode };
}
