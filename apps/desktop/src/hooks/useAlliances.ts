import { invoke } from "@tauri-apps/api/core";
import { useAlliances as useSharedAlliances } from "@wavvon/ui";
import { readInfo } from "../utils/publicHub";
import type { AllianceInfo, AllianceSharedChannel } from "../types";

/** Which alliances the open hub is in, and what they share. */
export function useAlliances(activeHubId: string | null, hubUrl: string | null) {
  return useSharedAlliances({
    activeHubId,
    // An older hub lists shared channels it cannot open like its own.
    listAlliances: async () => {
      if (!hubUrl) return [];
      const { capabilities } = await readInfo<{ capabilities?: string[] }>(hubUrl);
      return capabilities?.includes("alliance.channels") ? invoke<AllianceInfo[]>("list_alliances") : [];
    },
    listSharedChannels: (allianceId) =>
      invoke<AllianceSharedChannel[]>("list_alliance_shared_channels", { allianceId }),
  });
}
