import type { Hub } from "@shared/types";
import { DevicesSection } from "../DevicesSection";
import type { PerAccountProps } from "@wavvon/ui";
import type { IdentityRecord } from "@identity/index";

interface Props extends PerAccountProps<IdentityRecord> {
  hubs: Hub[];
}

// What can act as the selected account: its linked devices (subkey certs), and
// how to link another.
export function DevicesTab(props: Props) {
  const activeHubUrl = props.hubs.find((h) => h.is_active)?.hub_url;
  if (!props.managing) return null;
  return <DevicesSection activeHubUrl={activeHubUrl} account={props.managing} />;
}
