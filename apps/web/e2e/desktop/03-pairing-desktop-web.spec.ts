import { test, expect } from "@playwright/test";
import { inviteLink } from "./helpers/hubLinks";
import { expectInHub, hubApi, HUB_URL, APP_URL, uniqueName } from "../live/helpers/live";
import { attachDesktopOnFailure, launchDesktopApp, type DesktopApp } from "./helpers/desktopApp";
import { createDesktopIdentity, joinHub } from "./helpers/onboardDesktop";

// D03 — the same pairing protocol from the other end: the desktop app issues
// the code and a browser claims it. D02 covers web offering; this one is what
// says the two clients agree on the payload in *both* directions rather than
// happening to meet in one.
//
// The desktop app is the only side that can be the existing device here — it
// holds the entropy and signs the offer — so the browser arrives with no
// identity at all, which is also the real shape of "I installed the web client
// on a second machine".

test.describe("desktop → web pairing", () => {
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

  test("a browser pairs to the desktop app's identity", async ({ page, browser }) => {
    test.setTimeout(600_000);

    // The owner context exists only to mint an invite — the pairing itself is
    // between the desktop app and a fresh browser.
    await page.goto("/");
    await expectInHub(page);
    const invite = await hubApi<{ code: string }>(page, "/invites", { method: "POST", body: {} });

    const desktopName = uniqueName("Desktop");
    await createDesktopIdentity(desktop.page, desktopName);
    await joinHub(desktop.page, desktopName, inviteLink(HUB_URL, invite.code));

    // Desktop: Settings → Devices → Link a device. The hub it just joined is
    // its home hub, which is where the code points the new device.
    await desktop.page.locator(".user-menu-trigger:visible").click();

    await desktop.page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
    await desktop.page.getByRole("button", { name: "Devices", exact: true }).click();
    const devices = desktop.page.locator(".settings-content");
    await devices.getByRole("button", { name: "Link a device" }).click();
    await expect(devices.getByRole("combobox")).toHaveValue("90");
    await devices.getByRole("button", { name: "Show the code" }).click();
    const codeArea = devices.getByRole("textbox", { name: "Pairing code" });
    await expect(codeArea).toBeVisible({ timeout: 30_000 });
    let code = "";
    await expect(async () => {
      code = await codeArea.inputValue();
      expect(code.length).toBeGreaterThan(20);
    }).toPass({ timeout: 30_000 });
    const offer = JSON.parse(code) as { identity_id: string; signature: string };
    expect(offer.signature).toMatch(/^[0-9a-f]{128}$/);

    // A fresh browser claims it — no identity, no storage state.
    const context = await browser.newContext({
      baseURL: APP_URL,
      storageState: { cookies: [], origins: [] },
    });
    try {
      const nd = await context.newPage();
      await nd.goto("/");
      await nd.getByRole("button", { name: /^Link to a device/ }).click();
      await nd.getByLabel("Device name").fill("Paired browser");
      await nd.getByLabel("Pairing code").fill(code);
      await nd.getByRole("button", { name: "Link this device" }).click();

      // Desktop: the claim arrives with a fingerprint to confirm.
      const confirm = desktop.page.getByRole("button", { name: "Confirm pairing" });
      await expect(confirm).toBeVisible({ timeout: 60_000 });
      await confirm.click();
      await expect(devices.getByText(/^Linked/).filter({ hasText: "Paired browser" })).toBeVisible({
        timeout: 60_000,
      });

      // The hub's device registry is the neutral witness: the browser's subkey
      // now hangs off the desktop's identity.
      await expect(async () => {
        const certs = await hubApi<{ device_label: string }[]>(
          page,
          `/identity/${offer.identity_id}/devices`,
        );
        expect(certs.map((c) => c.device_label)).toContain("Paired browser");
      }).toPass({ timeout: 30_000 });
    } finally {
      await context.close();
    }
  });
});
