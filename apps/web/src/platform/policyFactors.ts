import { parsePasskeyDatum, type Factor, type PolicyHub } from "@wavvon/sdk";

/** The guardians a policy can still name once its home hubs are `hubs`: a
 *  passkey keeps the credentials registered on those hubs (one per hub, the
 *  rest are gone with their hub) and is dropped when none is left; an admin
 *  guardian goes with its hub. Every other kind does not depend on the hubs. */
export function factorsForHubs(factors: readonly Factor[], hubs: readonly PolicyHub[]): Factor[] {
  const keys = new Set(hubs.map((h) => h.hub_pubkey));
  return factors.flatMap((f) => {
    if (f.kind === "admin") return f.admin_hub && keys.has(f.admin_hub) ? [f] : [];
    if (f.kind !== "passkey") return [f];
    const data = f.public_data.filter((d) => {
      try {
        return keys.has(parsePasskeyDatum(d).hub_pubkey);
      } catch {
        return false;
      }
    });
    return data.length ? [{ ...f, public_data: data }] : [];
  });
}
