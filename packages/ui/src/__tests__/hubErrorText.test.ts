import { beforeAll, describe, expect, it } from "vitest";
import i18n, { initI18n, setLanguage } from "@wavvon/i18n";
import { hubErrorText } from "../utils/hubErrorText";

beforeAll(async () => { await initI18n("en"); });

describe("hubErrorText", () => {
  it("names the missing permission by its label", () => {
    expect(hubErrorText("Missing permission: messages.send")).toBe("You need the \"Send messages\" permission for that.");
    expect(hubErrorText("403:Missing permission: messages.send")).toBe("You need the \"Send messages\" permission for that.");
  });

  it("names a refusal by its code, through any wrapper, keeping its values", () => {
    expect(hubErrorText("hub answered 409: Channel 'città' already exists")).toBe("Channel 'città' already exists");
    expect(hubErrorText("hub answered 403: ")).toBe(i18n.t("errors.hub.no_reason"));
    expect(hubErrorText('{"error":"Invalid invite code"}')).toBe("Invalid invite code");
    expect(hubErrorText('"Invalid invite code"')).toBe("Invalid invite code");
    expect(hubErrorText("429: Rate limit exceeded")).toBe("Rate limit exceeded");
    expect(hubErrorText("pack_full")).toBe(i18n.t("refusal.pack_full"));
  });

  it("translates a refusal into the reader's language", async () => {
    await setLanguage("it");
    try {
      const text = hubErrorText("409: Channel 'città' already exists");
      expect(text).toBe(i18n.t("refusal.channel_already_exists", { 0: "città" }));
      expect(text).toContain("città");
      expect(text).not.toBe("Channel 'città' already exists");
    } finally {
      await setLanguage("en");
    }
  });

  it("leaves any other text alone", () => {
    expect(hubErrorText("Something odd")).toBe("Something odd");
    expect(hubErrorText("HubApiError: Something odd")).toBe("Something odd");
    expect(hubErrorText("403:Something odd")).toBe("Something odd");
    expect(hubErrorText('"Something odd"')).toBe("Something odd");
  });
});
