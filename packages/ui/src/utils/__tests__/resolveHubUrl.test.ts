import { describe, expect, it } from "vitest";
import { resolveHubUrl } from "../resolveHubUrl";

describe("resolveHubUrl", () => {
  it("resolves a relative path against the hub address", () => {
    expect(resolveHubUrl("/webhooks/a/b", "https://hub.example")).toBe("https://hub.example/webhooks/a/b");
  });

  it("keeps a path prefix and drops a trailing slash", () => {
    expect(resolveHubUrl("/webhooks/a/b", "https://host.example/hub/slug/")).toBe("https://host.example/hub/slug/webhooks/a/b");
  });

  it("leaves an absolute URL as it is", () => {
    expect(resolveHubUrl("https://public.example/webhooks/a/b", "https://hub.example")).toBe("https://public.example/webhooks/a/b");
  });

  it("leaves the path alone when no hub address is known", () => {
    expect(resolveHubUrl("/webhooks/a/b", "")).toBe("/webhooks/a/b");
  });
});
