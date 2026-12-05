import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { openHubAdminSection } from "../helpers/settings";
import { expectInHub, uniqueName, confirmInApp, listRow, addSoundboardClip } from "./helpers/live";

// P7 — soundboard admin UI (soundboard.md): add a clip, see it listed,
// delete it. The client decodes the file and re-encodes the chosen piece to
// Opus-in-Ogg, so the fixture is real audio; playback is not asserted here
// (P66 does that).

const CLIP = readFileSync(new URL("../fixtures/tone-440.ogg", import.meta.url));

test("add, list, and delete a soundboard clip", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);

  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Hub settings" }).click();
  await openHubAdminSection(page, "Soundboard");
  await expect(page.getByRole("heading", { name: "Soundboard" })).toBeVisible();

  const clipName = uniqueName("horn");
  await addSoundboardClip(page, clipName, { name: "horn.ogg", mimeType: "audio/ogg", buffer: CLIP });

  // The clip is its own row, and the hub's computed duration is on the line
  // under its name.
  const row = listRow(page, clipName);
  await expect(row.locator(".vs-row-desc")).toContainText("1 s");

  // Remove it, going through the app's own confirmation.
  await row.getByRole("button", { name: "Remove" }).click();
  await confirmInApp(page);
  await expect(row).toBeHidden({ timeout: 10000 });
});
