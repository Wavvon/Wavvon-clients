import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import { inviteLink } from "./helpers/hubLinks";
import { channelButton, expectInHub, hubApi, HUB_URL, uniqueName } from "../live/helpers/live";
import { attachDesktopOnFailure, launchDesktopApp, type DesktopApp } from "./helpers/desktopApp";
import { createDesktopIdentity, joinHub } from "./helpers/onboardDesktop";

// D12 — a screenshot in the Windows clipboard pastes into the desktop app
// (clients#1235). The picture is put there the way the snipping tool does, as
// a bitmap and by another program: whether the web view hands that over is
// what no browser test can tell.

function powershell(script: string): string {
  return execFileSync("powershell", ["-NoProfile", "-STA", "-Command", `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; ${script}`], { encoding: "utf8" });
}

test.describe("pasting a screenshot on desktop", () => {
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

  test("a bitmap from another program is attached and sent", async ({ page }) => {
    test.setTimeout(600_000);
    await page.goto("/");
    await expectInHub(page);
    const channel = uniqueName("shot").toLowerCase();
    await hubApi(page, "/channels", { method: "POST", body: { name: channel } });
    const invite = await hubApi<{ code: string }>(page, "/invites", { method: "POST", body: {} });
    const name = uniqueName("Desktop");
    await createDesktopIdentity(desktop.page, name);
    await joinHub(desktop.page, name, inviteLink(HUB_URL, invite.code), { homeHub: false });
    await channelButton(desktop.page, channel).click();

    const box = desktop.page.getByPlaceholder(/^Message #/).first();
    await expect(box).toBeVisible();
    powershell("$b = New-Object System.Drawing.Bitmap 64,48; [System.Windows.Forms.Clipboard]::SetImage($b)");
    await box.press("Control+v");
    const pasted = desktop.page.getByRole("img", { name: /^Pasted image .*\.png$/ });
    await expect(pasted).toHaveCount(1);
    await box.press("Enter");
    const sent = desktop.page.locator(".message-attachment-img");
    await expect(sent).toHaveCount(1, { timeout: 15_000 });
    await expect.poll(() => sent.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBe(64);
  });
});
