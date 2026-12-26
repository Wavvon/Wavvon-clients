import { afterEach, beforeEach, describe, expect, it } from "vitest";
import i18n, { initI18n, setLanguage } from "@wavvon/i18n";
import { formatDateTime } from "@wavvon/core";
import { cardText } from "../cardText";
import { holds } from "../holds";

describe("cardText", () => {
  beforeEach(async () => { await initI18n(); await setLanguage("it"); });
  afterEach(async () => { await setLanguage("en"); });

  it("names a poll in the reader's language, whatever its question holds", () => {
    const label = i18n.t("polls.card.label");
    expect(cardText("**Poll:** cost $& or $1?")).toBe(`**${label}** cost $& or $1?`);
    expect(cardText("[anna via hub-b] **Poll:** Pizza?")).toBe(`[anna via hub-b] **${label}** Pizza?`);
  });

  it("gives an event's time in the reader's zone", () => {
    const at = formatDateTime(Date.UTC(2026, 11, 31, 20, 5) / 1000, { dateStyle: "medium", timeStyle: "short" });
    expect(cardText("**Raid** — 2026-12-31 20:05 UTC")).toBe(`**Raid** — ${at}`);
  });

  it("says when a reminded event starts", () => {
    expect(cardText("**Raid** — starts in 1 minutes")).toBe("**Raid** — inizia tra 1 minuto");
  });

  it("leaves what people write alone", () => {
    for (const s of ["see you 2026-12-31 20:05 UTC", "Poll: yes", "**bold** text"]) expect(cardText(s)).toBe(s);
  });
});

describe("holds", () => {
  const role = (id: string, ...permissions: string[]) => ({ id, permissions });
  it("follows the granted permission, and the owner has them all", () => {
    expect(holds([role("mod", "moderation.kick")], "moderation.kick")).toBe(true);
    expect(holds([role("mod", "moderation.kick")], "moderation.ban.permanent")).toBe(false);
    expect(holds([role("builtin-owner")], "moderation.ban.permanent")).toBe(true);
    expect(holds([], "moderation.kick")).toBe(false);
  });
});
