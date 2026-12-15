import { useMemo, useState } from "react";
import { RecoveryPage } from "@wavvon/ui";
import { buildRecoveryActions } from "../../utils/recoveryActions";
import type { Hub } from "../../types";

export function RecoveryTab({ hubs, activeHubUrl, refuseChange }: { hubs: Hub[]; activeHubUrl: string; refuseChange: () => boolean }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const hub = hubs.find((h) => h.hub_id === chosen) ?? hubs.find((h) => h.hub_url === activeHubUrl) ?? hubs[0];
  const actions = useMemo(() => (hub ? buildRecoveryActions(hub.hub_url) : null), [hub?.hub_url]);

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
