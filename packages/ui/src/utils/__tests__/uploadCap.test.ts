import { beforeAll, describe, expect, it } from "vitest";
import i18n, { initI18n } from "../../../../i18n/i18n";
import { refuseOversize, uploadCapOf, UPLOAD_CEILING_BYTES } from "../uploadCap";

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
