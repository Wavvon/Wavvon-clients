import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Factor } from "@wavvon/sdk";
import i18n, { initI18n } from "../../../../i18n/i18n";
import { reviewPolicy } from "../policyReview";

const A = { url: "https://a.example", hub_pubkey: "aa".repeat(32) };
const phrase = (id: string): Factor => ({ factor_id: id, kind: "phrase", public_data: ["11".repeat(32), "22".repeat(32)] });
const totp: Factor = { factor_id: "t", kind: "totp", public_data: [] };
const review = (factors: Factor[], threshold: number, older: () => Promise<string[]>, refusal: string | null = null) =>
  reviewPolicy(i18n.t, { factors, threshold, home_hubs: [A], refusal }, factors.map((f) => ({ factorId: f.factor_id, kind: f.kind as "phrase" })), older);

describe("the review before a recovery policy is signed", () => {
  beforeAll(async () => { await initI18n("en"); });

  it("allows a single guardian, which never locks", async () => {
    expect(await review([phrase("p")], 1, async () => [])).toEqual({ refusal: null, samePlace: [], hubAlone: null, locks: false });
  });

  it("names the hub that could recover the identity by itself", async () => {
    expect(await review([totp], 1, async () => [])).toMatchObject({ refusal: null, hubAlone: "a.example" });
  });

  it("names a home hub too old for it, and refuses", async () => {
    const r = await review([phrase("p")], 1, async () => [A.url]);
    expect(r.refusal).toContain("a.example runs an older version");
  });

  it("asks no hub its version for a policy every hub takes", async () => {
    const older = vi.fn(async () => [A.url]);
    expect(await review([phrase("p"), phrase("q"), totp], 2, older)).toMatchObject({ refusal: null, hubAlone: null, locks: true });
    expect(older).not.toHaveBeenCalled();
  });
});
