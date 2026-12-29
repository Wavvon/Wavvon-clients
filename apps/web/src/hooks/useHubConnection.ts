import i18n from "@wavvon/i18n";
import { useState, useCallback } from "react";

export function useHubConnection() {
  const [hubConnected, setHubConnected] = useState<Record<string, boolean>>({});
  const [reconnectingHubs, setReconnectingHubs] = useState<Record<string, boolean>>({});

  const handleStatusChange = useCallback(
    (hubId: string, hubName: string, connected: boolean, setAssertive: (msg: string) => void) => {
      setHubConnected((prev) => {
        const was = prev[hubId];
        if (connected && was === false) {
          setAssertive(i18n.t("toast.reconnected_announce", { hub: hubName }));
        } else if (!connected && was !== false) {
          setAssertive(i18n.t("toast.disconnected_announce", { hub: hubName }));
          setReconnectingHubs((r) => ({ ...r, [hubId]: true }));
        }
        if (connected) {
          setReconnectingHubs((r) => { const n = { ...r }; delete n[hubId]; return n; });
        }
        return { ...prev, [hubId]: connected };
      });
    },
    [],
  );

  /** A visit to an allied room is no hub of the member's: kept, not announced. */
  const markVisit = useCallback((linkId: string, connected: boolean) => {
    setHubConnected((prev) => (prev[linkId] === connected ? prev : { ...prev, [linkId]: connected }));
  }, []);

  return {
    markVisit,
    hubConnected,
    reconnectingHubs,
    handleStatusChange,
  };
}
