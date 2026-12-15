import type { BlockEntry, Hub } from "@shared/types";
import { PrivacyPage, type PerAccountProps } from "@wavvon/ui";
import type { IdentityRecord } from "@identity/index";
import { getActiveAccountId } from "@identity/index";
import { lookupIssuerHub } from "../../../platform/adminActions";
import { profileEditorActions } from "../../../utils/profileEditorActions";
import { DISCOVERY_URL } from "../../../constants";
import { useAccountBlocks } from "../useAccountBlocks";
import { useDirectoryListing } from "../useDirectoryListing";
import { useHubTrust } from "../../../utils/hubTrust";

interface Props extends PerAccountProps<IdentityRecord> {
  hubs: Hub[];
  blocks: BlockEntry[];
  onUnblock: (pubkey: string) => void;
  knownNames: Record<string, string | null>;
}

// Who the selected account has blocked, who can find it, and which hubs it
// trusts or distrusts. The per-hub switches are the active account's own sessions, so
// they stay off while another account is selected.
export function PrivacyTab({ managing, ...props }: Props) {
  if (!managing) return null;
  return <PrivacyBody key={managing.id} account={managing} {...props} />;
}

function PrivacyBody({ account, hubs, blocks, onUnblock, knownNames }: Omit<Props, "managing"> & { account: IdentityRecord }) {
  const hubTrust = useHubTrust();
  const accountBlocks = useAccountBlocks(account, blocks, onUnblock, knownNames);
  const directory = useDirectoryListing(account, DISCOVERY_URL ?? null);
  const isActive = account.id === getActiveAccountId();

  return (
    <PrivacyPage
      blocks={accountBlocks}
      directory={DISCOVERY_URL && directory ? directory : undefined}
      hubs={hubs.map((h) => ({ id: h.hub_id, name: h.hub_name }))}
      visibility={isActive ? {
        loadFindableByAllies: profileEditorActions.loadFindableByAllies,
        saveFindableByAllies: profileEditorActions.saveFindableByAllies,
        loadWidgetHidden: profileEditorActions.loadWidgetHidden,
        saveWidgetHidden: profileEditorActions.saveWidgetHidden,
      } : {}}
      trust={{ trust: hubTrust.trust, onChange: hubTrust.setTrust, lookupHub: lookupIssuerHub }}
    />
  );
}
