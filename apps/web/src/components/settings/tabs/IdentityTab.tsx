import { useMemo } from "react";
import type { Hub } from "@shared/types";
import { ActiveAccountOnlyNotice, IdentityRecoveryPage, type PerAccountProps } from "@wavvon/ui";
import { switchAccount, type IdentityRecord } from "@identity/index";
import { recoverySetupActions } from "../../../platform/commands/recovery";
import { useIdentityStatus } from "../../../hooks/useIdentityStatus";
import { MULTI_HUB } from "../../../constants";
import { MoveToUserClientSection } from "../MoveToUserClientSection";

interface Props extends PerAccountProps<IdentityRecord> {
  hubs: Hub[];
  onOpenDevices: () => void;
}

// Settings → Identity & recovery: the home hubs and the recovery policy of
// the active identity (identity-control-ux.md §2-§4).
export function IdentityTab({ hubs, managing, activeId, onOpenDevices }: Props) {
  const status = useIdentityStatus();
  const actions = useMemo(() => recoverySetupActions(), [status?.identityId]); // eslint-disable-line react-hooks/exhaustive-deps
  const joined = hubs.map((h) => ({ url: h.hub_url, name: h.hub_name }));
  return (
    <>
      {managing && managing.id !== activeId && (
        <ActiveAccountOnlyNotice label={managing.account_label ?? managing.id.slice(0, 8)} onSwitch={() => switchAccount(managing.id)} />
      )}
      <IdentityRecoveryPage status={status} joined={joined} actions={actions} />
      {!MULTI_HUB && <MoveToUserClientSection onOpenDevices={onOpenDevices} />}
    </>
  );
}
