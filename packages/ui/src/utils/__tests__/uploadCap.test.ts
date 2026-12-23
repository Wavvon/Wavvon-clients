import { beforeAll, describe, expect, it } from "vitest";
import i18n, { initI18n } from "../../../../i18n/i18n";
import { ownerHub, refuseOversize, refuseOversizeShared, smallerCap, uploadCapOf, UPLOAD_CEILING_BYTES } from "../uploadCap";

describe("a file past the hub's upload cap (Wavvon-clients#1089)", () => {
  beforeAll(async () => { await initI18n("en"); });

  it("is refused before uploading, naming the file and the limit", () => {
    const big = new File([new Uint8Array(3 * 1024 * 1024)], "clip.mp4");
    expect(() => refuseOversize(big, 2 * 1024 * 1024)).toThrow(i18n.t("composer.file_too_large", { name: "clip.mp4", max: "2 MB" }));
    expect(() => refuseOversize(big, 4 * 1024 * 1024)).not.toThrow();
    expect(() => refuseOversize(big, null)).not.toThrow();
  });

  it("reads a hub that publishes no cap as the ceiling every hub keeps", () => {
    expect(uploadCapOf({ max_upload_bytes: 5 })).toBe(5);
    expect(uploadCapOf({})).toBe(UPLOAD_CEILING_BYTES);
  });
});

describe("a shared channel's cap is its owning hub's (Wavvon-clients#1098)", () => {
  const channels = [{ channel_id: "c1", hub_public_key: "A", hub_name: "Orbita" }];
  beforeAll(async () => { await initI18n("en"); });
  const members = [{ hub_public_key: "A", hub_url: "https://a.example" }, { hub_public_key: "B", hub_url: "https://b.example" }];
  it("finds the owner by the channel's hub key", () => {
    expect(ownerHub(channels, members, "c1")).toEqual({ url: "https://a.example", name: "Orbita" });
    expect(ownerHub(channels, members, "other")).toBeNull();
    expect(ownerHub(channels, [], "c1")).toBeNull();
  });
  it("takes the smaller of the caps it knows", () => {
    expect(smallerCap(5, 2)).toBe(2);
    expect(smallerCap(null, 2)).toBe(2);
    expect(smallerCap(5, null)).toBe(5);
    expect(smallerCap(null, null)).toBeNull();
  });
  it("names the owning hub when its cap is the one that refuses", () => {
    const MB = 1024 * 1024;
    const file = new File([new Uint8Array(3 * MB)], "clip.mp4");
    expect(() => refuseOversizeShared(file, 5 * MB, { cap: 2 * MB, name: "Orbita" }))
      .toThrow(i18n.t("composer.file_too_large_on", { name: "clip.mp4", hub: "Orbita", max: "2 MB" }));
    expect(() => refuseOversizeShared(file, 2 * MB, { cap: 5 * MB, name: "Orbita" }))
      .toThrow(i18n.t("composer.file_too_large", { name: "clip.mp4", max: "2 MB" }));
    expect(() => refuseOversizeShared(file, 5 * MB, null)).not.toThrow();
    expect(() => refuseOversizeShared(file, 5 * MB, { cap: 4 * MB, name: "Orbita" })).not.toThrow();
  });
});
