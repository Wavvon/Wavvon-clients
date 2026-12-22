import { beforeAll, describe, expect, it } from "vitest";
import i18n, { initI18n, setLanguage } from "../../../../i18n/i18n";
import { hubErrorText } from "../hubErrorText";

describe("hubErrorText", () => {
  beforeAll(async () => {
    await initI18n("en");
  });

  it("names a refusal by its code and keeps its values", () => {
    expect(hubErrorText("hub answered 409: Channel 'città' already exists")).toBe(
      "Channel 'città' already exists",
    );
    expect(hubErrorText('{"error":"Invalid invite code"}')).toBe("Invalid invite code");
  });

  it("translates by code into the reader's language", async () => {
    await setLanguage("it");
    try {
      const text = hubErrorText("409: Channel 'città' already exists");
      expect(text).toContain("città");
      expect(text).toBe(i18n.t("refusal.channel_already_exists", { 0: "città" }));
      expect(text).not.toBe("Channel 'città' already exists");
    } finally {
      await setLanguage("en");
    }
  });

  it("leaves text it does not know as it came", () => {
    expect(hubErrorText("something else entirely")).toBe("something else entirely");
  });

  it("still words a missing permission with the permission's label", () => {
    expect(hubErrorText("403: Missing permission: channels.manage")).toContain(
      i18n.t("hub.admin.roles.perm.channels.manage", { defaultValue: "channels.manage" }),
    );
  });
});
