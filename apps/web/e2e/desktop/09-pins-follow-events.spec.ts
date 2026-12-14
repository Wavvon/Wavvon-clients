import { test, expect } from "@playwright/test";
import { inviteLink } from "./helpers/hubLinks";
import { channelButton, expectInHub, hubApi, HUB_URL, uniqueName } from "../live/helpers/live";
import { attachDesktopOnFailure, launchDesktopApp, type DesktopApp } from "./helpers/desktopApp";
import { createDesktopIdentity, joinHub } from "./helpers/onboardDesktop";

// D09 — the desktop pins modal follows pins made elsewhere. Desktop's WS loop
// did not model message_pinned / message_unpinned at all, so an open modal
// never changed (Wavvon-clients#775). The web half is live P55.

test.describe("desktop pins modal", () => {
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

  test("an open pins modal shows a pin made on another client", async ({ page }) => {
    test.setTimeout(600_000);
    await page.goto("/");
    await expectInHub(page);

    const name = uniqueName("dpins");
    const channel = await hubApi<{ id: string }>(page, "/channels", { method: "POST", body: { name } });
    const body = `desktop-pin ${Date.now()}`;
    const message = await hubApi<{ id: string }>(page, `/channels/${channel.id}/messages`, {
      method: "POST",
      body: { content: body },
    });
    const invite = await hubApi<{ code: string }>(page, "/invites", { method: "POST", body: {} });

    const d = desktop.page;
    const who = uniqueName("Desktop");
    await createDesktopIdentity(d, who);
    await joinHub(d, who, inviteLink(HUB_URL, invite.code));
    await channelButton(d, name).click({ timeout: 60_000 });
    await expect(d.getByText(body).first()).toBeVisible({ timeout: 30_000 });

    await d.getByTitle("Pinned messages").click();
    const modal = d.getByRole("dialog", { name: /Pinned messages/ });
    await expect(modal.getByText("No pinned messages.")).toBeVisible({ timeout: 30_000 });

    await hubApi(page, `/channels/${channel.id}/pins/${message.id}`, { method: "POST" });
    await expect(modal.getByText(body)).toBeVisible({ timeout: 15_000 });

    await hubApi(page, `/channels/${channel.id}/pins/${message.id}`, { method: "DELETE" });
    await expect(modal.getByText("No pinned messages.")).toBeVisible({ timeout: 15_000 });
  });
});
