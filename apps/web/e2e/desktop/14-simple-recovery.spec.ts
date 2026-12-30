import { test, expect } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { inviteLink } from "./helpers/hubLinks";
import { expectInHub, hubApi, HUB_URL, uniqueName } from "../live/helpers/live";
import { attachDesktopOnFailure, launchDesktopApp, type DesktopApp } from "./helpers/desktopApp";
import { createDesktopIdentity, joinHub } from "./helpers/onboardDesktop";

// D14: simple recovery through the Rust shell: the hub's admins alone, which
// the review allows with a warning naming the hub (clients#1239).

test.describe("simple recovery on the desktop", () => {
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

  test("one guardian is signed and shown", async ({ page }) => {
    test.setTimeout(600_000);
    await page.goto("/");
    await expectInHub(page);
    const invite = await hubApi<{ code: string }>(page, "/invites", { method: "POST", body: {} });
    const d = desktop.page;
    const name = uniqueName("SimpleD");
    await createDesktopIdentity(d, name);
    await joinHub(d, name, inviteLink(HUB_URL, invite.code));
    if (!(await d.locator(".settings-modal").isVisible())) {
      await d.locator(".user-menu-trigger:visible").click();
      await d.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
    }
    await openSettingsSection(d, "Identity & recovery");
    const wizard = d.getByRole("dialog", { name: "Set up recovery" });
    await d.getByRole("button", { name: "Set up recovery" }).first().click();
    // The hub holds eight authenticators: each one cancelled is taken back.
    for (let i = 0; i < 10; i++) {
      await wizard.getByRole("button", { name: /^Authenticator app/ }).click();
      await expect(wizard.locator(".recovery-enrol code")).toBeVisible({ timeout: 15_000 });
      await wizard.locator(".recovery-enrol").getByRole("button", { name: "Cancel" }).click();
      await d.waitForTimeout(500);
    }
    await wizard.getByRole("button", { name: /^Hub admin/ }).click();
    await wizard.getByRole("button", { name: "Choose", exact: true }).click();
    await expect(wizard.getByText(/Whoever runs .+ could take your identity.*You have 3 days/)).toBeVisible({ timeout: 15_000 });
    if (process.env.WAVVON_SHOTS) await d.screenshot({ path: `${process.env.WAVVON_SHOTS}/desktop-simple.png` });
    await wizard.getByRole("button", { name: "Sign and save" }).click();
    await expect(wizard).toHaveCount(0, { timeout: 30_000 });
    await expect(d.getByText(/1 of 1 guardians/)).toBeVisible();
    await expect(d.getByRole("button", { name: "Stronger recovery" })).toBeEnabled();
  });
});
