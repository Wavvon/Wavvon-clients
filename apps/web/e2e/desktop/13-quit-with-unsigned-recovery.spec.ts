import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { inviteLink } from "./helpers/hubLinks";
import { expectInHub, hubApi, HUB_URL, uniqueName } from "../live/helpers/live";
import { attachDesktopOnFailure, launchDesktopApp, type DesktopApp } from "./helpers/desktopApp";
import { createDesktopIdentity, joinHub } from "./helpers/onboardDesktop";

// D13 — closing the desktop window with a recovery setup not signed asks
// first (clients#1236), and closes at once when there is none. The close is
// the real one, from outside the web view, which `beforeunload` never sees.

/** The windows of the app built from a checkout, not an installed copy. */
function builtApps(then: string): string {
  return execFileSync("powershell", ["-NoProfile", "-Command", `Get-Process wavvon-desktop -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*\\target\\debug\\*' } | ForEach-Object { ${then} }; exit 0`], { encoding: "utf8" }).trim();
}
const closeWindow = () => builtApps("[void]$_.CloseMainWindow()");
const running = () => builtApps("$_.Id") !== "";

test.describe("quitting the desktop app with an unsigned recovery setup", () => {
  let desktop: DesktopApp;

  test.beforeAll(async () => {
    desktop = await launchDesktopApp();
  });

  // eslint-disable-next-line no-empty-pattern
  test.afterEach(async ({}, testInfo) => {
    await attachDesktopOnFailure(desktop, testInfo);
  });

  test.afterAll(async () => {
    await desktop?.close();
  });

  test("asks, stays when told to, and closes when confirmed", async ({ page }) => {
    test.setTimeout(600_000);
    await page.goto("/");
    await expectInHub(page);
    const invite = await hubApi<{ code: string }>(page, "/invites", { method: "POST", body: {} });
    const d = desktop.page;
    const name = uniqueName("Quitter");
    await createDesktopIdentity(d, name);
    await joinHub(d, name, inviteLink(HUB_URL, invite.code));

    if (!(await d.locator(".settings-modal").isVisible())) {
      await d.locator(".user-menu-trigger:visible").click();
      await d.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
    }
    await openSettingsSection(d, "Identity & recovery");
    const wizard = d.getByRole("dialog", { name: "Set up recovery" });
    await d.getByRole("button", { name: "Set up recovery" }).first().click();
    await wizard.getByRole("button", { name: "Stronger recovery" }).click();
    await wizard.getByRole("button", { name: /^Recovery phrase/ }).click();
    const items = wizard.locator(".recovery-phrase-words li");
    await expect(items).toHaveCount(24);
    const words = await items.allTextContents();
    await wizard.getByRole("button", { name: "I wrote them down" }).click();
    for (const label of await wizard.locator(".recovery-word-check").all()) {
      const n = Number(/Word (\d+)/.exec((await label.textContent()) ?? "")![1]);
      await label.locator("input").fill(words[n - 1]);
    }
    await wizard.locator(".recovery-enrol").getByRole("button", { name: "Next" }).click();
    // The place carries this device's name, on desktop too (clients#1238).
    await wizard.getByRole("radio", { name: /^This device \(.+\)/ }).check();
    await wizard.getByRole("button", { name: "Add guardian" }).click();
    await openSettingsSection(d, "Appearance");
    await openSettingsSection(d, "Identity & recovery");
    await expect(wizard.locator(".recovery-guardian-list li")).toHaveCount(1);

    const ask = d.getByRole("dialog", { name: "Your recovery changes are not saved yet" });
    closeWindow();
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(ask).toHaveCount(0);
    expect(running()).toBe(true);
    closeWindow();
    await ask.getByRole("button", { name: "Quit anyway" }).click();
    await expect.poll(running, { timeout: 15_000 }).toBe(false);
  });
});
