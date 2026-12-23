// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

import { useDirectoryListing } from "./useDirectoryListing";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  invokeMock.mockReset();
});

async function render(master: boolean, hubs: string[]) {
  invokeMock.mockImplementation(async (cmd: string) => {
    if (cmd === "identity_home_hubs") return hubs;
    if (cmd === "directory_identity_can_publish") return master;
    return undefined;
  });
  let out: ReturnType<typeof useDirectoryListing> = null;
  function Probe() {
    out = useDirectoryListing("https://dir.example");
    return null;
  }
  root = createRoot(document.createElement("div"));
  await act(async () => root!.render(createElement(Probe)));
  return out as ReturnType<typeof useDirectoryListing>;
}

describe("Findable in the directory on desktop", () => {
  it("the master device with a home hub publishes through the shell", async () => {
    const d = await render(true, ["https://home.example"]);
    expect(d?.disabledReason).toBeNull();
    await d!.actions.publish({ name: "Ada", tagline: "hi", tags: ["chess"], languages: ["it"] });
    expect(invokeMock).toHaveBeenCalledWith("directory_identity_publish", {
      directoryUrl: "https://dir.example",
      homeHub: "https://home.example",
      name: "Ada",
      tagline: "hi",
      tags: ["chess"],
      languages: ["it"],
    });
    await d!.actions.unpublish();
    expect(invokeMock).toHaveBeenCalledWith("directory_identity_unpublish", { directoryUrl: "https://dir.example" });
  });

  it("a linked device is shown the switch disabled with the reason", async () => {
    const d = await render(false, ["https://home.example"]);
    expect(d?.disabledReason).toBe("findable.no_master");
  });

  it("without a home hub the reason is the home hub", async () => {
    const d = await render(true, []);
    expect(d?.disabledReason).toBe("findable.no_home_hub");
  });
});
