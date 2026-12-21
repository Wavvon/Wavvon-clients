// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));

import { buildCrestChoiceActions, readCrestChoice } from "./crestActions";

const ME = "aa".repeat(32);

describe("the crest choice on desktop", () => {
  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
  });

  it("without a home hub, a choice made is read back, so None can take it off", async () => {
    // No home hub: the synced set keeps nothing and the get reads null.
    invokeMock.mockImplementation(async (cmd: string) => (cmd === "synced_setting_get" ? null : undefined));
    // No hubs to tell: applying the choice to hubs is the shared helper's, tested in @wavvon/ui.
    const actions = buildCrestChoiceActions([], ME);
    await actions.setChoice("https://a.example");
    expect(await actions.getChoice()).toBe("https://a.example");
    await actions.setChoice("");
    expect(await actions.getChoice()).toBe("");
  });

  it("with nothing chosen on this device, reads the crest the hubs say is worn", async () => {
    invokeMock.mockImplementation(async (cmd: string, args: { hubUrl?: string }) => {
      if (cmd === "synced_setting_get") return null;
      if (cmd === "get_user_profile") return args.hubUrl === "https://b.example" ? { crest: { hub_url: "https://a.example" } } : { crest: null };
      return undefined;
    });
    const actions = buildCrestChoiceActions([{ hub_url: "https://c.example" } as never, { hub_url: "https://b.example" } as never], ME);
    expect(await actions.getChoice()).toBe("https://a.example");
  });

  it("prefers the value synced through the home hubs, and keeps accounts apart", async () => {
    localStorage.setItem(`wavvon.crest:${ME}`, "https://old.example");
    invokeMock.mockResolvedValue("https://synced.example");
    expect(await readCrestChoice(ME)).toBe("https://synced.example");
    invokeMock.mockResolvedValue(null);
    expect(await readCrestChoice("bb".repeat(32))).toBeNull();
  });
});
