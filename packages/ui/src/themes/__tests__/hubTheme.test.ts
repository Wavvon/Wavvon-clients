import { describe, expect, it } from "vitest";
import { sha256Hex } from "../gallery";
import { serveHub } from "../../utils/__tests__/serveHub";
import { loadHubTheme } from "../hubTheme";
import { exportTheme, newTheme } from "../theme";

describe("hub theme", () => {
  it("fetches by the hash URL once, and refuses a body that does not match", async () => {
    const bytes = exportTheme(newTheme("Hub", "dark"));
    const sha = await sha256Hex(bytes);
    const urls = serveHub({
      [`https://hub.example/hub/theme/${sha}`]: bytes,
      [`https://other.example/hub/theme/${"00".repeat(32)}`]: bytes,
    });
    const pkg = await loadHubTheme("https://hub.example/", sha);
    expect(pkg.manifest.name).toBe("Hub");
    await loadHubTheme("https://hub.example", sha);
    expect(urls).toEqual([`https://hub.example/hub/theme/${sha}`]);

    await expect(loadHubTheme("https://other.example", "00".repeat(32))).rejects.toThrow(/hash/);
  });
});
