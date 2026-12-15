import { formatPubkey } from "@wavvon/core";
import { PrivacyPage, type HubVisibilityActions, type TrustRoot } from "@wavvon/ui";
import type { BlockEntry, Hub } from "../../types";
import { DISCOVERY_URL } from "../../constants";
import { lookupIssuerHub } from "../../hooks/hubAdminActions";
import { useDirectoryListing } from "./useDirectoryListing";

interface Props {
  hubs: Hub[];
  blocks: BlockEntry[];
  onUnblock: (pubkey: string) => void;
  knownNames: Record<string, string | null>;
  visibility: HubVisibilityActions;
  trustRoots: TrustRoot[];
  onTrustChange: (roots: TrustRoot[]) => void;
}

// Who the active account has blocked, who can find it, and whose badges it believes.
export function PrivacyTab({ hubs, blocks, onUnblock, knownNames, visibility, trustRoots, onTrustChange }: Props) {
  const directory = useDirectoryListing(DISCOVERY_URL ?? null);
  return (
    <PrivacyPage
      blocks={{
        rows: blocks.map((b) => ({ pubkey: b.pubkey, name: knownNames[b.pubkey] || formatPubkey(b.pubkey), since: b.since })),
        onUnblock,
      }}
      directory={DISCOVERY_URL && directory ? directory : undefined}
      hubs={hubs.map((h) => ({ id: h.hub_id, name: h.hub_name }))}
      visibility={visibility}
      trust={{ roots: trustRoots, onChange: onTrustChange, lookupHub: lookupIssuerHub }}
    />
  );
}
