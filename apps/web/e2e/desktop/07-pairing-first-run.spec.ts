import { test, expect } from "@playwright/test";
import { expectInHub, hubApi, uniqueName } from "../live/helpers/live";
import { attachDesktopOnFailure, launchDesktopApp, type DesktopApp } from "./helpers/desktopApp";

// D07 — a fresh desktop install pairs to a web identity from its first-run
// gate (issue #378). D02 pairs from Settings, which a desktop only reaches
// after creating a throwaway identity first; on a fresh install there is no
// account to write the pairing into, so this is the path that makes the
// paired subkey the device's first account.

test.describe("web → fresh desktop pairing", () => {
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

  test("a fresh desktop pairs from its first-run gate", async ({ page }) => {
    test.setTimeout(600_000);

    await page.goto("/");
    await expectInHub(page);

    await page.locator(".user-menu-trigger:visible").click();
    await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Devices", exact: true }).click();
    const devices = page.locator(".settings-content");
    await devices.getByRole("button", { name: "Link a device" }).click();
    await devices.getByRole("button", { name: "Show the code" }).click();
    const codeBox = devices.getByRole("textbox", { name: "Pairing code" });
    let code = "";
    await expect(async () => {
      code = await codeBox.inputValue();
      expect(code.length).toBeGreaterThan(20);
    }).toPass({ timeout: 15_000 });
    const offer = JSON.parse(code) as { identity_id: string };

    const label = uniqueName("Fresh desktop");
    await desktop.page.getByRole("button", { name: /^Link to a device/ }).click();
    await desktop.page.getByRole("textbox", { name: "Pairing code" }).fill(code);
    await desktop.page.getByRole("textbox", { name: "Device name" }).fill(label);
    await desktop.page.getByRole("button", { name: "Link this device", exact: true }).click();

    await expect(devices.getByRole("button", { name: "Confirm pairing" })).toBeVisible({ timeout: 60_000 });
    await devices.getByRole("button", { name: "Confirm pairing" }).click();

    await expect(desktop.page.getByRole("heading", { name: "Name this account" })).toBeVisible({ timeout: 60_000 });
    await desktop.page.getByRole("button", { name: "Continue", exact: true }).click();

    // The gate is gone: the linked subkey is now this device's account.
    await expect(desktop.page.getByRole("button", { name: /^Link to a device/ })).toHaveCount(0, {
      timeout: 15_000,
    });
    const accounts = await desktop.page.evaluate(() =>
      (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string) => Promise<{ kind: string; is_active: boolean }[]> } })
        .__TAURI_INTERNALS__.invoke("list_accounts"),
    );
    expect(accounts).toEqual([expect.objectContaining({ kind: "linked", is_active: true })]);
    await expect(async () => {
      const certs = await hubApi<{ device_label: string }[]>(page, `/identity/${offer.identity_id}/devices`);
      expect(certs.map((c) => c.device_label)).toContain(label);
    }).toPass({ timeout: 30_000 });
  });
});
