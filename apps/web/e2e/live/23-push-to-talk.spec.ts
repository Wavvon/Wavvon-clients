import { test, expect } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub } from "./helpers/live";

// P23 — push-to-talk settings (Settings → Voice and video). The audio gating is a live
// voice-path behavior (hard to observe under fake media), so this verifies
// the card is picked, a key is bound, and both persist across a reload.

async function openVoiceSettings(page: import("@playwright/test").Page) {
  await page.locator(".user-menu-trigger:visible").click();

  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Voice");
}

test("pick push-to-talk and bind a key; it persists", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openVoiceSettings(page);

  const ptt = page.getByRole("radio", { name: "Only while I hold a key" });
  await ptt.check();
  await page.getByRole("button", { name: "Change key" }).click();
  await page.keyboard.press("KeyT");
  await expect(page.locator(".vs-keycap")).toHaveText("T");

  // Nothing is stored until Save: the one notice at the bottom holds the draft.
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("wavvon.ptt"))).toContain("\"enabled\":true");

  await page.reload();
  await expectInHub(page);
  await openVoiceSettings(page);
  await expect(page.locator(".vs-keycap")).toHaveText("T", { timeout: 10000 });
  await expect(page.getByRole("radio", { name: "Only while I hold a key" })).toBeChecked();
});
