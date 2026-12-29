import { describe, expect, it } from "vitest";
import type { Factor } from "@wavvon/sdk";
import { factorsForHubs } from "../policyFactors";

const hub = (k: string) => ({ url: `https://${k}.example`, hub_pubkey: k });
const factors: Factor[] = [
  { factor_id: "t", kind: "totp", public_data: [] },
  { factor_id: "p", kind: "passkey", public_data: ["a|rp|01|-7|aa", "b|rp|02|-7|bb"] },
  { factor_id: "x", kind: "admin", admin_hub: "a", public_data: [] },
];

describe("factorsForHubs: a home hub leaving the policy", () => {
  it("takes its passkey credential and its admin guardian with it", () => {
    const kept = factorsForHubs(factors, [hub("b")]);
    expect(kept.map((f) => f.factor_id)).toEqual(["t", "p"]);
    expect(kept[1].public_data).toEqual(["b|rp|02|-7|bb"]);
  });

  it("drops a passkey with no credential left", () => {
    expect(factorsForHubs(factors, [hub("c")]).map((f) => f.factor_id)).toEqual(["t"]);
  });

  it("keeps everything when every hub stays", () => {
    expect(factorsForHubs(factors, [hub("a"), hub("b")])).toEqual(factors);
  });
});
