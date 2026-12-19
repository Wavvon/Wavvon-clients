import { useMemo } from "react";
import { IdentityRecoveryPage } from "@wavvon/ui";
import type { Hub } from "../../types";
import { recoverySetupActions } from "../../identity/recovery";
import { useIdentityStatus } from "../../hooks/useIdentityStatus";

// Settings → Identity & recovery: the home hubs and the recovery policy of
// the active identity (identity-control-ux.md §2-§4).
export function IdentityTab({ hubs }: { hubs: Hub[] }) {
  const status = useIdentityStatus();
  const actions = useMemo(() => recoverySetupActions(), [status?.identityId]); // eslint-disable-line react-hooks/exhaustive-deps
  const joined = hubs.map((h) => ({ url: h.hub_url, name: h.hub_name }));
  return <IdentityRecoveryPage status={status} joined={joined} actions={actions} />;
}
