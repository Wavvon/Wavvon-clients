import { describe, expect, it } from "vitest";
import { readsAgain, type IdentityStatus, type RecoveryPolicyView } from "../identityTypes";

const status = (over: Partial<IdentityStatus>) => ({ policy: null, recoveries: [], approvals: [], ...over }) as IdentityStatus;
const policy = (behindHubs: string[]) => ({ behindHubs }) as unknown as RecoveryPolicyView;

describe("when the identity's state is read again", () => {
  it("while no home hub answers, so the guardians reach the ones that missed them", () => {
    expect(readsAgain(status({ policy: undefined }))).toBe(true);
  });

  it("while a home hub misses the guardians", () => {
    expect(readsAgain(status({ policy: policy(["https://b.example"]) }))).toBe(true);
  });

  it("while a friend's recovery waits for this user, not once it is over", () => {
    const approval = { requestHash: "h", identityId: "i", runningHubUrl: "u", deviceLabel: "", openedAt: 0 };
    expect(readsAgain(status({ approvals: [approval] }))).toBe(true);
    expect(readsAgain(status({ approvals: [{ ...approval, over: true }] }))).toBe(false);
  });

  it("not when everything is known and in step", () => {
    expect(readsAgain(status({ policy: policy([]) }))).toBe(false);
    expect(readsAgain(status({}))).toBe(false);
    expect(readsAgain(null)).toBe(false);
  });
});
