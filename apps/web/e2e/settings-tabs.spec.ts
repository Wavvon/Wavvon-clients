import { test, expect } from "@playwright/test";
import { openSettingsSection } from "./helpers/settings";
import { injectSession, mockJson, HUB_URL } from "./helpers/mockApi";

// Settings nav regression: every user-settings tab must be reachable and the
// Webcam card must render its device menu. Mock-API — no real hub needed.

const ME_INFO = {
  public_key: "my-pubkey",
  display_name: "Tester",
  avatar: null,
  approval_status: "approved",
  roles: [],
};

async function setupBaseRoutes(page: import("@playwright/test").Page) {
  await injectSession(page);
  await mockJson(page, `${HUB_URL}/channels`, []);
  await mockJson(page, `${HUB_URL}/users`, []);
  await mockJson(page, `${HUB_URL}/me`, ME_INFO);
  await mockJson(page, `${HUB_URL}/conversations`, []);
  await mockJson(page, `${HUB_URL}/alliances`, []);
  await page.route(`${HUB_URL}/**`, (route) => {
    const url = route.request().url();
    if (url.includes("/apps") || url.includes("/voice") || url.includes("/dh-key") || url.includes("/unread")) {
      void route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    } else {
      void route.fallback();
    }
  });
}

test("user settings shows every menu entry, and every page is reachable", async ({ page }) => {
  await setupBaseRoutes(page);
  await page.goto("/");
  await page.locator(".user-menu-trigger:visible").click({ timeout: 10000 });

  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  const menu = page.locator(".settings-menu");
  for (const name of ["Profile", "Voice and video", "Appearance", "Keybinds", "Notifications", "Account and backup", "Identity & recovery", "Devices", "Privacy and blocks", "Help and information"]) {
    // The entry's name can carry a warning triangle's label after it.
    const entry = menu.getByRole("button", { name: new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "( [A-Z].*)?$") });
    await expect(entry).toBeVisible();
    await entry.click();
    await expect(page.getByRole("heading", { name, exact: true }).first()).toBeVisible();
  }
});

test("webcam card renders the device menu", async ({ page }) => {
  await setupBaseRoutes(page);
  await page.goto("/");
  await page.locator(".user-menu-trigger:visible").click({ timeout: 10000 });

  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Camera");
  await expect(page.locator("#camera-device")).toBeVisible();
});
