import { describe, expect, it } from "vitest";
import { policyNamesOtherHubs, type IdentityStatus } from "./identityTypes";

function status(homeHubs: string[] | null, policyHubs: string[] | null): IdentityStatus {
  return {
    homeHubs,
    policy: policyHubs ? { threshold: 2, waitDays: 7, guardians: [], homeHubs: policyHubs, issuedAt: 0 } : null,
  } as unknown as IdentityStatus;
}

describe("policyNamesOtherHubs", () => {
  it("is quiet when the policy names the chosen hubs, trailing slash or not", () => {
    expect(policyNamesOtherHubs(status(["https://a.example", "https://b.example/"], ["https://b.example", "https://a.example"]))).toBe(false);
  });
  it("speaks when a hub was added, removed or replaced", () => {
    expect(policyNamesOtherHubs(status(["https://a.example", "https://c.example"], ["https://a.example"]))).toBe(true);
    expect(policyNamesOtherHubs(status(["https://a.example"], ["https://a.example", "https://b.example"]))).toBe(true);
    expect(policyNamesOtherHubs(status(["https://c.example"], ["https://a.example"]))).toBe(true);
  });
  it("says nothing while either side is unknown or there is no policy", () => {
    expect(policyNamesOtherHubs(status(null, ["https://a.example"]))).toBe(false);
    expect(policyNamesOtherHubs(status(["https://a.example"], null))).toBe(false);
  });
});
