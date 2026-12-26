import { test, expect } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub, HUB_URL, OWNER_PUBKEY, APP_URL } from "./helpers/live";
import { callOn } from "./helpers/secondHub";

// P28 — linking a device. The owner's master device opens "Link a device",
// picks the idle limit (90 days preselected) and shows the code; a brand-new
// browser context (the new device) claims it, the master approves after
// comparing fingerprints, and the new device enters the hub as the SAME
// identity — a linked device with its own subkey cert.

test("a device the master turns down is told", async ({ page, browser }) => {
  await page.goto("/");
  await expectInHub(page);
  await page.locator(".user-menu-trigger:visible").click();
  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Devices");
  const devices = page.locator(".settings-content");
  await devices.getByRole("button", { name: "Link a device" }).click();
  await devices.getByRole("button", { name: "Show the code" }).click();
  const codeBox = devices.getByRole("textbox", { name: "Pairing code" });
  await expect(codeBox).toHaveValue(/.{20,}/, { timeout: 10000 });
  const context = await browser.newContext({ baseURL: APP_URL, storageState: { cookies: [], origins: [] } });
  try {
    const nd = await context.newPage();
    await nd.goto("/");
    await nd.getByRole("button", { name: /^Link to a device/ }).click();
    await nd.getByLabel("Device name").fill("Unwanted device");
    await nd.getByLabel("Pairing code").fill(await codeBox.inputValue());
    await nd.getByRole("button", { name: "Link this device" }).click();
    await devices.getByRole("button", { name: "Reject" }).click({ timeout: 20000 });
    await expect(nd.getByText("Your other device turned this one down.")).toBeVisible({ timeout: 15000 });
  } finally {
    await context.close();
  }
});

test("pair a new device and resolve it to the owner's identity", async ({ page, browser }) => {
  test.setTimeout(120000);
  await page.goto("/");
  await expectInHub(page);

  // Owner: Settings → Devices → Link a device.
  await page.locator(".user-menu-trigger:visible").click();

  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Devices");
  // The code, the claim to approve and its fingerprint all appear under
  // "Link a device" and stay there while the page polls for the claim.
  const devices = page.locator(".settings-content");
  await devices.getByRole("button", { name: "Link a device" }).click();
  await expect(devices.getByRole("combobox")).toHaveValue("90");
  await devices.getByRole("button", { name: "Show the code" }).click();
  const codeBox = devices.getByRole("textbox", { name: "Pairing code" });
  await expect(codeBox).toBeVisible({ timeout: 10000 });
  await expect(async () => {
    expect((await codeBox.inputValue()).length).toBeGreaterThan(20);
  }).toPass({ timeout: 10000 });
  const code = await codeBox.inputValue();

  // New device: a fresh context with no identity.
  const context = await browser.newContext({
    baseURL: APP_URL,
    storageState: { cookies: [], origins: [] },
  });
  try {
    const nd = await context.newPage();
    await nd.goto("/");
    await nd.getByRole("button", { name: /^Link to a device/ }).click();
    await nd.getByLabel("Device name").fill("Second device");
    await nd.getByLabel("Pairing code").fill(code);
    await nd.getByRole("button", { name: "Link this device" }).click();

    // Owner: the claim arrives. Approving means comparing fingerprints first:
    // the one the owner is shown must be the one the new device shows itself.
    const confirmPairing = devices.getByRole("button", { name: "Confirm pairing" });
    await expect(confirmPairing).toBeVisible({ timeout: 20000 });
    const claimed = (await devices.locator(".pairing-fingerprint").textContent())?.trim() ?? "";
    expect(claimed).toMatch(/^([0-9a-f]{2}:){7}[0-9a-f]{2}$/);
    await expect(nd.getByText(`This device's fingerprint is ${claimed}.`)).toBeVisible();
    await confirmPairing.click();

    // New device: a linked identity is new here, so it is labelled, then the
    // skippable local profile step — it inherits the identity's profile.
    const labelStep = nd.getByRole("heading", { name: "Name this account" });
    await labelStep.waitFor({ state: "visible", timeout: 20000 }).catch(() => {});
    if (await labelStep.isVisible()) {
      await nd.getByRole("button", { name: "Continue", exact: true }).click();
    }
    const profileStep = nd.getByRole("heading", { name: "Set up your profile" });
    await profileStep.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
    if (await profileStep.isVisible()) {
      await nd.getByRole("button", { name: "Skip for now" }).click();
    }

    // New device: it joins the home hubs of its identity by itself.
    await expectInHub(nd);

    // The hub resolves the linked subkey to the owner's identity: the new
    // device acts as the same user, not a separate one.
    const me = await callOn<{ public_key: string }>(nd, HUB_URL, "/me");
    expect(me.public_key).toBe(OWNER_PUBKEY);
  } finally {
    await context.close();
  }
});
