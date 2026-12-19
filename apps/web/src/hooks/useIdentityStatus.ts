import { useEffect, useState } from "react";
import type { IdentityStatus } from "@wavvon/ui";
import { currentIdentityStatus, onIdentityStatus, refreshIdentityStatus } from "../platform/identityStatus";

/** The identity as every screen reads it; read again on mount. */
export function useIdentityStatus(): IdentityStatus | null {
  const [status, setStatus] = useState<IdentityStatus | null>(currentIdentityStatus);
  useEffect(() => {
    const off = onIdentityStatus(setStatus);
    void refreshIdentityStatus().catch(() => undefined);
    return off;
  }, []);
  return status;
}
