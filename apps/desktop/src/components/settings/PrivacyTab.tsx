import { formatPubkey } from "@wavvon/core";
import { PrivacyPage, type HubVisibilityActions } from "@wavvon/ui";
import type { BlockEntry, Hub } from "../../types";
import { DISCOVERY_URL } from "../../constants";
import { lookupIssuerHub } from "../../hooks/hubAdminActions";
import { useDirectoryListing } from "./useDirectoryListing";
import { useHubTrust } from "../../hooks/useHubTrust";

interface Props {
  hubs: Hub[];
  blocks: BlockEntry[];
  onUnblock: (pubkey: string) => void;
  knownNames: Record<string, string | null>;
  visibility: HubVisibilityActions;
}

// Who the active account has blocked, who can find it, and which hubs it trusts or distrusts.
export function PrivacyTab({ hubs, blocks, onUnblock, knownNames, visibility }: Props) {
  const directory = useDirectoryListing(DISCOVERY_URL ?? null);
  const hubTrust = useHubTrust();
  return (
    <PrivacyPage
      blocks={{
        rows: blocks.map((b) => ({ pubkey: b.pubkey, name: knownNames[b.pubkey] || formatPubkey(b.pubkey), since: b.since })),
        onUnblock,
      }}
      directory={DISCOVERY_URL && directory ? directory : undefined}
      hubs={hubs.map((h) => ({ id: h.hub_id, name: h.hub_name }))}
      visibility={visibility}
      trust={{ trust: hubTrust.trust, onChange: hubTrust.setTrust, lookupHub: lookupIssuerHub }}
    />
  );
}
