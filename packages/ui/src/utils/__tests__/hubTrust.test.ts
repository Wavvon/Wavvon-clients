import { describe, expect, it } from "vitest";
import { EMPTY_HUB_TRUST, hubStanding, markHub, normalizePubkey, parseHubTrust, serializeHubTrust } from "../hubTrust";

const A = "a".repeat(64);
const B = "b".repeat(64);

describe("hub trust lists", () => {
  it("keeps a hub on one list at most, moving it when marked again", () => {
    let t = markHub(EMPTY_HUB_TRUST, { pubkey: A, label: "Angeli" }, "trusted");
    expect(hubStanding(t, A)).toBe("trusted");
    t = markHub(t, { pubkey: A }, "distrusted");
    expect(t.trusted).toEqual([]);
    expect(t.distrusted).toEqual([{ pubkey: A, label: "Angeli" }]);
    t = markHub(t, { pubkey: A }, null);
    expect(hubStanding(t, A)).toBeNull();
    expect(t).toEqual(EMPTY_HUB_TRUST);
  });

  it("matches by key whatever its case and refuses what is not a key", () => {
    const t = markHub(EMPTY_HUB_TRUST, { pubkey: ` ${A.toUpperCase()} ` }, "trusted");
    expect(hubStanding(t, A)).toBe("trusted");
    expect(markHub(EMPTY_HUB_TRUST, { pubkey: "Angeli" }, "trusted")).toBe(EMPTY_HUB_TRUST);
    expect(normalizePubkey("0x" + A)).toBeNull();
  });

  it("round-trips, and survives a broken or doubled store", () => {
    const t = markHub(markHub(EMPTY_HUB_TRUST, { pubkey: A, label: "Angeli" }, "trusted"), { pubkey: B }, "distrusted");
    expect(parseHubTrust(serializeHubTrust(t))).toEqual(t);
    expect(parseHubTrust("not json")).toEqual(EMPTY_HUB_TRUST);
    expect(parseHubTrust(null)).toEqual(EMPTY_HUB_TRUST);
    const both = JSON.stringify({ trusted: [{ pubkey: A }, { pubkey: "bad" }], distrusted: [{ pubkey: A }, { pubkey: B }] });
    expect(parseHubTrust(both)).toEqual({ trusted: [{ pubkey: A }], distrusted: [{ pubkey: B }] });
  });
});
