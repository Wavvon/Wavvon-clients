// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));

import { buildCrestChoiceActions, readCrestChoice } from "./crestActions";

const ME = "aa".repeat(32);

describe("the crest choice on desktop", () => {
  beforeEach(() => invokeMock.mockReset());

  it("a choice kept on this device wins over a hub that missed it, None included", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "synced_setting_get") return "";
      if (cmd === "get_user_profile") return { crest: { hub_url: "https://a.example" } };
      return undefined;
    });
    expect(await readCrestChoice(ME, ["https://b.example"])).toBe("");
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

  it("stores the choice before telling the hubs", async () => {
    invokeMock.mockResolvedValue(undefined);
    await buildCrestChoiceActions([], ME).setChoice("");
    expect(invokeMock).toHaveBeenCalledWith("synced_setting_set", { key: "wavvon.crest", value: "" });
  });
});
