import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { IdentityBannerStack } from "@wavvon/ui";
import { removeAccount } from "../../accounts/store";
import { useIdentityStatus } from "../../hooks/useIdentityStatus";
import { dismissIdentityNotice } from "../../identity/status";
import { cancelOwnRecovery } from "../../identity/recovery";

const ACK_KEY = "wavvon.recoveryAcknowledged";

function loadAck(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(ACK_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

// The red recovery banner and the identity notices, on every screen
// (identity-control-ux.md §5-§6).
export function IdentityBanners({ onOpenIdentitySettings, onOpenRecoveryQueue }: {
  onOpenIdentitySettings: () => void;
  onOpenRecoveryQueue: (hubId: string) => void;
}) {
  const status = useIdentityStatus();
  // "It's me" hides the banner on this device for this session only: the
  // request is still open on the hubs and comes back on the next start.
  const [ack, setAck] = useState<Set<string>>(loadAck);
  return (
    <IdentityBannerStack
      status={status}
      acknowledged={ack}
      onCancel={(hash) => cancelOwnRecovery(hash, status?.recoveries.find((r) => r.requestHash === hash)?.provenKinds ?? [])}
      onItsMe={(hash) => {
        const next = new Set(ack).add(hash);
        sessionStorage.setItem(ACK_KEY, JSON.stringify([...next]));
        setAck(next);
      }}
      onDismiss={dismissIdentityNotice}
      onOpenGuardians={onOpenIdentitySettings}
      onOpenRecoveryQueue={onOpenRecoveryQueue}
      // A device that was unlinked: its account here is of no use any more.
      onRemoveAccount={() => {
        void invoke<string>("get_my_public_key")
          .then((id) => removeAccount(id))
          .then(() => window.location.reload());
      }}
    />
  );
}
