import { afterAll, beforeAll, describe, expect, it } from "vitest";
import i18n, { initI18n, setLanguage } from "@wavvon/i18n";
import { errorText, hubErrorText } from "../hubErrorText";

describe("a hub's refusal reads in the reader's language (Wavvon-clients#1075)", () => {
  beforeAll(async () => {
    await initI18n();
    await setLanguage("it");
  });
  afterAll(async () => {
    await setLanguage("en");
  });

  it("translates the refusals QA met in English", () => {
    expect(hubErrorText("Channel 'general-discussion' already exists")).toBe(i18n.t("refusal.channel_already_exists", { 0: "general-discussion" }));
    expect(hubErrorText("Channel 'general-discussion' already exists")).toContain("esiste già");
    expect(errorText(new Error("hub answered 403: Invalid invite code"))).toBe("Codice d'invito non valido");
    expect(hubErrorText("Missing permission: channels.manage")).not.toContain("Missing permission");
    expect(hubErrorText("Cannot grant permission 'moderation.kick' you do not hold")).toContain("Non puoi dare \"Espellere membri\"");
  });

  it("says how long slow mode lasts, and never shows a proxy's page", () => {
    expect(hubErrorText('Error: 429:{"error":"slowmode","retry_after_secs":54}')).toBe(i18n.t("channel.slowmode_wait", { seconds: 54 }));
    const page = "<html>\r\n<head><title>502 Bad Gateway</title></head>\r\n<body>nginx</body></html>";
    expect(hubErrorText(`502:${page}`)).toBe(i18n.t("identity.error.hub_silent"));
    expect(hubErrorText("<!DOCTYPE html><html><body>Payload too large</body></html>")).toBe(i18n.t("errors.hub.no_reason"));
  });

  it("leaves what is no refusal, and nothing, as it came", () => {
    expect(hubErrorText("something else")).toBe("something else");
    expect(hubErrorText(String(new Error("Frase già tradotta")))).toBe("Frase già tradotta");
    expect(hubErrorText(null)).toBe("");
    expect(hubErrorText(hubErrorText("Invalid invite code"))).toBe("Codice d'invito non valido");
  });
});
