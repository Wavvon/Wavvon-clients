import type { TFunction } from "i18next";
import { policyHubAlone, policyLocks, recoveryPolicyWarnings, type Factor, type PolicyHub } from "@wavvon/sdk";
import type { DraftGuardian, PolicyReview } from "../components/identity/RecoverySetupWizard";

const hostOf = (url: string) => url.replace(/^https?:\/\//, "");

interface Checked {
  threshold: number;
  factors: Factor[];
  home_hubs: PolicyHub[];
  /** What the identity rules refuse, in their own words. */
  refusal: string | null;
}

/**
 * What the wizard shows before signing: a refusal, or what the policy allows
 * and the user may not expect. `olderHubs` answers the home hubs without
 * `recovery.simple`; it is asked only for a policy such a hub would refuse.
 */
export async function reviewPolicy(t: TFunction, p: Checked, guardians: DraftGuardian[], olderHubs: () => Promise<string[]>): Promise<PolicyReview> {
  const alone = policyHubAlone(p);
  let refusal = p.refusal;
  if (!refusal && (p.threshold < 2 || alone)) {
    const older = await olderHubs();
    if (older.length) refusal = t("identity.wizard.review.older_hub", { hubs: older.map(hostOf).join(", "), count: older.length });
  }
  const samePlace = recoveryPolicyWarnings(p, Object.fromEntries(guardians.map((g) => [g.factorId, g.place])))
    .flatMap((w) => (w.kind === "same_place" ? [{ factorIds: w.factorIds, place: w.place }] : []));
  return { refusal, samePlace, hubAlone: alone ? hostOf(alone.url) : null, locks: policyLocks(p) };
}
