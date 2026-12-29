import { expect, type Page } from "@playwright/test";
import { uniqueName } from "./live";
import { expectInRoom, openChannel, row, WORLD } from "./alliance";

// What people of two allied hubs do with each other beyond the channel itself.
// Shared by the web spec and the desktop one: either side may be a desktop.

export interface Someone { page: Page; name: string }

/** `from` whispers to `to`, both in the room, and stops. */
export async function whispers(from: Someone, to: Someone): Promise<void> {
  const badge = to.page.locator(".participant-whisper-badge");
  await from.page.getByTitle("Whisper", { exact: true }).click();
  const panel = from.page.locator(".whisper-panel");
  await panel.locator(".whisper-target-item", { hasText: to.name }).locator("input").check();
  await panel.getByRole("button", { name: /Whisper to \d+ target/ }).click();
  await expect(badge.first()).toBeVisible({ timeout: 15_000 });
  await expect(to.page.getByText(`${from.name} is whispering to you`).first()).toBeVisible();
  await from.page.getByTitle("Whisper", { exact: true }).click();
  await from.page.locator(".whisper-active-banner").getByRole("button", { name: "Stop" }).click();
  await panel.locator(".whisper-panel-close").click();
  await expect(badge).toHaveCount(0, { timeout: 15_000 });
}

/** `visitor`, in the allied room, refuses whispers: `other`'s does not reach them. */
export async function refusesWhispers(visitor: Someone, other: Someone): Promise<void> {
  const panel = visitor.page.locator(".whisper-panel");
  const optout = async (on: boolean) => {
    await visitor.page.getByTitle("Whisper", { exact: true }).click();
    await panel.locator(".whisper-optout-row input").setChecked(on);
    await panel.locator(".whisper-panel-close").click();
  };
  await visitor.page.getByTitle("Whisper", { exact: true }).click();
  // The other hub knows none of the visitor's channels and roles.
  for (const tab of ["Channels", "Roles"]) {
    await expect(panel.getByRole("button", { name: tab, exact: true })).toBeDisabled();
    await expect(panel.getByRole("button", { name: tab, exact: true })).toHaveAttribute("title", new RegExp(WORLD!.host.name));
  }
  await panel.locator(".whisper-panel-close").click();
  await optout(true);
  await other.page.getByTitle("Whisper", { exact: true }).click();
  const theirs = other.page.locator(".whisper-panel");
  await theirs.locator(".whisper-target-item", { hasText: visitor.name }).locator("input").setChecked(true);
  await theirs.getByRole("button", { name: /Whisper to \d+ target/ }).click();
  await visitor.page.waitForTimeout(3000);
  await expect(visitor.page.locator(".participant-whisper-badge")).toHaveCount(0);
  await optout(false);
  await expect(visitor.page.locator(".participant-whisper-badge").first()).toBeVisible({ timeout: 15_000 });
  await other.page.getByTitle("Whisper", { exact: true }).click();
  await other.page.locator(".whisper-active-banner").getByRole("button", { name: "Stop" }).click();
  await theirs.locator(".whisper-panel-close").click();
}

/** `from` plays a clip of their own hub: `to` sees who played what. */
export async function playsClip(from: Someone, to: Someone, clip: string): Promise<void> {
  await from.page.getByRole("button", { name: "Soundboard" }).first().click();
  await from.page.locator(".reaction-picker-popup .soundboard-clip-btn", { hasText: clip }).click();
  const chip = to.page.locator(".soundboard-chips", { hasText: clip });
  await expect(chip).toBeVisible({ timeout: 10_000 });
  await expect(chip).toContainText(from.name);
  await from.page.locator(".reaction-picker-overlay").click({ position: { x: 5, y: 5 } });
}

/** Double-clicks into the allied room, agreeing to the address notice. */
export async function entersRoom(page: Page): Promise<void> {
  const room = WORLD!.voice.name;
  const confirm = page.locator(".confirm-modal");
  await row(page, room).dblclick();
  await expect(confirm.or(page.locator(".voice-status-room")).first()).toBeVisible({ timeout: 30_000 });
  if (await confirm.isVisible()) await confirm.locator(".btn-primary, button").last().click();
  await expectInRoom(page, room);
  await openChannel(page, room);
}

/** `from` writes privately to `to`, met in the allied text channel, and is answered. */
export async function writesPrivately(from: Someone, to: Someone): Promise<void> {
  await openChannel(from.page, WORLD!.text.name);
  await from.page.locator("li.user-list-item", { hasText: to.name }).first().click({ button: "right" });
  await from.page.locator(".context-menu").getByText("Direct message").click();
  await dm(from.page, to.name, "hello");
  const said = await dm(from.page, to.name, "private");
  await to.page.getByTitle("Direct Messages").first().click();
  await to.page.locator("li.channel-item", { hasText: from.name }).click({ timeout: 20_000 });
  await expect(to.page.getByText(said)).toBeVisible({ timeout: 20_000 });
  const answer = await dm(to.page, from.name, "answer");
  await expect(from.page.getByText(answer)).toBeVisible({ timeout: 20_000 });
}

async function dm(page: Page, to: string, what: string): Promise<string> {
  await expect(page.locator("li.channel-item", { hasText: to })).toBeVisible({ timeout: 20_000 });
  const text = uniqueName(what);
  const box = page.getByPlaceholder("Write a message");
  await box.fill(text);
  await box.press("Enter");
  await expect(page.getByText(text)).toBeVisible({ timeout: 20_000 });
  // Never in the clear: that would have asked first.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return text;
}

export async function backToChannels(page: Page): Promise<void> {
  await page.locator(".top-bar-hubs:visible").click();
  await page.locator(".hub-drawer-open").first().click();
}

/** `from` asks `to`, met in the allied text channel, to be friends, and `to` accepts. */
export async function becomeFriends(from: Someone, to: Someone): Promise<void> {
  const open = async (page: Page) => {
    await page.getByTitle("Direct Messages").first().click();
    await page.getByTitle("Friends").first().click();
    return page.getByRole("dialog", { name: "Friends" });
  };
  await backToChannels(from.page);
  await openChannel(from.page, WORLD!.text.name);
  await from.page.locator("li.user-list-item", { hasText: to.name }).first().click({ button: "right" });
  await from.page.locator(".context-menu").getByText("Add friend").click();
  const theirs = await open(to.page);
  await theirs.getByRole("button", { name: "Accept" }).click({ timeout: 20_000 });
  await expect(theirs.locator(".friend-item")).toHaveCount(1, { timeout: 15_000 });
  await expect(await open(from.page).then((d) => d.locator(".friend-item"))).toHaveCount(1, { timeout: 20_000 });
  for (const p of [from.page, to.page]) await p.getByRole("dialog", { name: "Friends" }).getByRole("button", { name: "Close" }).click();
}
