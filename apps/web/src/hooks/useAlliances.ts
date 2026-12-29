import { useAlliances as useSharedAlliances } from "@wavvon/ui";
import { activeHubSupports, listAlliances, listAllianceSharedChannels } from "@platform";

const deps = {
  // An older hub lists shared channels it cannot open like its own.
  listAlliances: async () => (activeHubSupports("alliance.channels") ? listAlliances() : []),
  listSharedChannels: listAllianceSharedChannels,
};

export function useAlliances(activeHubId: string | null) {
  return useSharedAlliances({ ...deps, activeHubId });
}
