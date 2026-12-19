import { test, expect } from "@playwright/test";
import { inviteLink } from "./helpers/hubLinks";
import { expectInHub, hubApi, HUB_URL, uniqueName } from "../live/helpers/live";
import { attachDesktopOnFailure, launchDesktopApp, type DesktopApp } from "./helpers/desktopApp";
import { createDesktopIdentity, joinHub } from "./helpers/onboardDesktop";

// D02 — pairing a desktop device to a web identity.
//
// This could not be written until 2026-09-06: the two clients emitted
// different pairing codes — web a short `base64({hub, token})`, desktop the
// signed `PairingOffer` JSON its `parse_pairing_offer` wants — so neither
// could read the other's, in either direction, and nothing said so. The paste
// was simply rejected as invalid. decisions.md, "The pairing code is the
// signed offer itself, not a pointer to it", settled which shape wins; this is
// the spec that says the two clients actually speak it.
//
// What only a two-client run can prove: that the string one client *renders*
// is the string the other client *parses*, signature and all.

test.describe("web → desktop pairing", () => {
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

  test("a desktop device pairs to the web client's identity", async ({ page }) => {
    test.setTimeout(600_000);

    await page.goto("/");
    await expectInHub(page);

    // The desktop side already has an identity and a hub of its own: this is
    // the path for a device that is in use, as opposed to D07's fresh install.
    // Pairing adds the web identity as a second account beside it.
    const invite = await hubApi<{ code: string }>(page, "/invites", { method: "POST", body: {} });
    const desktopName = uniqueName("Desktop");
    await createDesktopIdentity(desktop.page, desktopName);
    await joinHub(desktop.page, desktopName, inviteLink(HUB_URL, invite.code));

    // Web (the master): Settings → Devices → Link a device, and read the code.
    await page.locator(".user-menu-trigger:visible").click();

    await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Devices", exact: true }).click();
    const devices = page.locator(".settings-content");
    await devices.getByRole("button", { name: "Link a device" }).click();
    await devices.getByRole("button", { name: "Show the code" }).click();
    const codeBox = devices.getByRole("textbox", { name: "Pairing code" });
    await expect(codeBox).toBeVisible({ timeout: 15_000 });
    let code = "";
    await expect(async () => {
      code = await codeBox.inputValue();
      expect(code.length).toBeGreaterThan(20);
    }).toPass({ timeout: 15_000 });

    // It is the signed offer, not a pointer to one — the property the desktop
    // side depends on, asserted here so a regression names itself rather than
    // failing as "the paste was rejected".
    const offer = JSON.parse(code) as { identity_id: string; home_hubs: string[]; signature: string };
    expect(offer.identity_id).toMatch(/^[0-9a-f]{64}$/);
    expect(offer.signature).toMatch(/^[0-9a-f]{128}$/);
    expect(offer.home_hubs.length).toBeGreaterThan(0);

    // Desktop: Settings → Account → add an account by pairing, and paste it.
    // Since the settings redesign, claiming a code is part of adding an
    // identity on both clients; Devices only offers codes.
    await desktop.page.locator(".user-menu-trigger:visible").click();
    await desktop.page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
    await desktop.page.getByRole("button", { name: /^Account and backup/ }).click();
    await desktop.page.getByRole("button", { name: "+ Add an account" }).click();
    await desktop.page.getByRole("button", { name: /^Link to a device/ }).click();
    await desktop.page.getByRole("textbox", { name: "Pairing code" }).fill(code);
    await desktop.page.getByRole("textbox", { name: "Device name" }).fill("Paired desktop");
    await desktop.page.getByRole("button", { name: "Link this device", exact: true }).click();

    // Web: the claim arrives, and approving it issues the cert.
    await expect(devices.getByRole("button", { name: "Confirm pairing" })).toBeVisible({ timeout: 60_000 });
    await devices.getByRole("button", { name: "Confirm pairing" }).click();

    // Desktop: linked, so the new account is named, and linked to *this*
    // identity: its subkey cert hangs off the web client's identity id rather
    // than seating it as a second member.
    await expect(desktop.page.getByRole("heading", { name: "Name this account" })).toBeVisible({
      timeout: 60_000,
    });
    await desktop.page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(async () => {
      const certs = await hubApi<{ device_label: string }[]>(
        page,
        `/identity/${offer.identity_id}/devices`,
      );
      expect(certs.map((c) => c.device_label)).toContain("Paired desktop");
    }).toPass({ timeout: 30_000 });

    // The paired identity sits beside the one the desktop already had.
    await expect(async () => {
      const accounts = await desktop.page.evaluate(() =>
        (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string) => Promise<{ kind: string }[]> } })
          .__TAURI_INTERNALS__.invoke("list_accounts"),
      );
      expect(accounts.map((a) => a.kind).sort()).toEqual(["linked", "master"]);
    }).toPass({ timeout: 15_000 });
  });
});
