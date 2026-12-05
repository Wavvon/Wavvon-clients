import { useMemo, useState } from "react";
import type { Hub } from "@shared/types";
import { RecoveryPage } from "@wavvon/ui";
import { recoveryActionsOnHub } from "../../../platform/commands/recoveryOnHub";

export function RecoveryTab({ hubs, refuseChange }: { hubs: Hub[]; refuseChange: () => boolean }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const hub = hubs.find((h) => h.hub_id === chosen) ?? hubs.find((h) => h.is_active) ?? hubs[0];
  const actions = useMemo(() => (hub ? recoveryActionsOnHub(hub) : null), [hub?.hub_id, hub?.hub_url]);

  return (
    <RecoveryPage
      hubs={hubs.map((h) => ({ id: h.hub_id, name: h.hub_name }))}
      hubId={hub?.hub_id ?? null}
      onHubChange={setChosen}
      actions={actions}
      refuseChange={refuseChange}
    />
  );
}
