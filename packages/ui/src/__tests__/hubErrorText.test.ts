import { beforeAll, describe, expect, it } from "vitest";
import { initI18n } from "@wavvon/i18n";
import { hubErrorText } from "../utils/hubErrorText";

beforeAll(async () => { await initI18n("en"); });

describe("hubErrorText", () => {
  it("names the missing permission by its label", () => {
    expect(hubErrorText("Missing permission: messages.send")).toBe("You need the \"Send messages\" permission for that.");
    expect(hubErrorText("403:Missing permission: messages.send")).toBe("You need the \"Send messages\" permission for that.");
  });

  it("knows the invite and rate-limit refusals", () => {
    expect(hubErrorText("Invalid invite code")).toBe("That invite code is not valid.");
    expect(hubErrorText("Rate limit exceeded")).toBe("You are doing that too fast. Try again in a moment.");
  });

  it("leaves any other text alone", () => {
    expect(hubErrorText("Something odd")).toBe("Something odd");
  });
});
