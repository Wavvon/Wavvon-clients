// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const publishListing = vi.fn(async () => "https://dir.example/identities/x");
const unpublishListing = vi.fn(async () => true);
const keys = { tag: "keys" };
vi.mock("@wavvon/sdk", () => ({
  DirectoryError: class extends Error {},
  publishListing: (...a: unknown[]) => publishListing(...(a as [])),
  unpublishListing: (...a: unknown[]) => unpublishListing(...(a as [])),
}));
vi.mock("@platform", () => ({
  asHubApiError: (_d: string, run: () => Promise<unknown>) => run(),
  fetchWithTimeout: vi.fn(),
  getHomeHubDesignation: async () => ({ hubs: ["https://home.example"] }),
}));
vi.mock("@identity/index", () => ({
  identityKeys: async () => keys,
  isMasterDevice: (rec: { keys: { controller_seed_hex?: string } }) => !!rec.keys.controller_seed_hex,
}));
vi.mock("../../platform/hubClients", () => ({ SESSION_RETRY: {} }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

import { useDirectoryListing } from "./useDirectoryListing";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  publishListing.mockClear();
  unpublishListing.mockClear();
});

async function render(master: boolean) {
  const account = { id: "aa".repeat(32), keys: master ? { controller_seed_hex: "11".repeat(32) } : {} } as never;
  let out: ReturnType<typeof useDirectoryListing> = null;
  function Probe() {
    out = useDirectoryListing(account, "https://dir.example/");
    return null;
  }
  root = createRoot(document.createElement("div"));
  await act(async () => root!.render(createElement(Probe)));
  return out as ReturnType<typeof useDirectoryListing>;
}

describe("Findable in the directory on web", () => {
  it("the master device publishes and removes with its identity keys", async () => {
    const d = await render(true);
    expect(d?.disabledReason).toBeNull();
    await d!.actions.publish({ name: "Ada", tagline: "", tags: [], languages: [] });
    expect(publishListing).toHaveBeenCalledWith(
      keys,
      { name: "Ada", tagline: "", tags: [], languages: [], kind: "person", contact: { home_hub: "https://home.example" } },
      { directory: "https://dir.example", retry: {} },
    );
    await d!.actions.unpublish();
    expect(unpublishListing).toHaveBeenCalledWith(keys, { directory: "https://dir.example", retry: {} });
  });

  it("a linked device is shown the switch disabled with the reason", async () => {
    const d = await render(false);
    expect(d?.disabledReason).toBe("findable.no_master");
  });
});
