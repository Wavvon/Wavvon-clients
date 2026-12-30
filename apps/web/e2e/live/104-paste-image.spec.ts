import { test, expect, type Page } from "@playwright/test";
import { channelButton, expectInHub, hubApi, newMemberPage, uniqueName } from "./helpers/live";

// P104 — Ctrl+V with a picture attaches it, in every place that takes files
// (clients#1235). The picture goes through the browser's own clipboard, so
// what the page gets is what a screenshot gives it.

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

async function copyPicture(page: Page, text?: string) {
  await page.evaluate(async (text) => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 48;
    c.getContext("2d")!.fillRect(0, 0, 64, 48);
    const png: Blob = await new Promise((r) => c.toBlob((b) => r(b!), "image/png"));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png, ...(text ? { "text/plain": new Blob([text], { type: "text/plain" }) } : {}) })]);
  }, text);
}

const PASTED = /Pasted image \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png/;

test("a copied picture pastes into a channel, a direct message and a forum", async ({ page, browser }) => {
  test.setTimeout(90000);
  const memberName = uniqueName("Pastepal");
  const { context } = await newMemberPage(browser, memberName);
  try {
    await page.goto("/");
    await expectInHub(page);
    const chat = uniqueName("paste").toLowerCase();
    const forum = uniqueName("pasteforum").toLowerCase();
    await hubApi(page, "/channels", { method: "POST", body: { name: chat } });
    await hubApi(page, "/channels", { method: "POST", body: { name: forum, channel_type: "forum" } });
    await page.reload();
    await expectInHub(page);

    await channelButton(page, chat).click();
    const box = page.getByPlaceholder(/^Message #/).first();
    const previews = page.getByRole("img", { name: PASTED });
    await copyPicture(page);
    await box.press("Control+v");
    await expect(previews).toHaveCount(1);
    // Nothing focused.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Control+v");
    await expect(previews).toHaveCount(2);
    // Text with a picture of it stays text.
    await copyPicture(page, "cell A1");
    await box.press("Control+v");
    await expect(box).toHaveValue("cell A1");
    await expect(previews).toHaveCount(2);
    await box.press("Enter");
    await expect(page.locator(".message-attachment-img")).toHaveCount(2, { timeout: 15000 });
    await expect
      .poll(() => page.$$eval(".message-attachment-img", (els) => els.every((e) => (e as HTMLImageElement).naturalWidth === 64)))
      .toBe(true);

    await copyPicture(page);
    const row = page.locator("li.user-list-item", { hasText: memberName });
    await row.click({ button: "right" });
    await page.locator(".context-menu").getByText("Direct message").click();
    await page.getByPlaceholder("Write a message").press("Control+v");
    await expect(page.getByRole("img", { name: PASTED })).toBeVisible();

    await page.goto("/");
    await expectInHub(page);
    await channelButton(page, forum).click();
    await page.getByRole("button", { name: "New post" }).first().click();
    await page.getByLabel("Title").fill("With a picture");
    await page.locator("#forum-body").fill("Body");
    await copyPicture(page);
    await page.locator("#forum-body").press("Control+v");
    await expect(page.locator(".forum-pending-attachment-row").getByText(PASTED)).toBeVisible();
    await page.locator(".forum-composer .btn-primary").click();
    await expect(page.locator(".forum-attachments img")).toHaveCount(1, { timeout: 15000 });
    await page.locator(".forum-reply-composer textarea").press("Control+v");
    await expect(page.locator(".forum-pending-attachment-row").getByText(PASTED)).toBeVisible();
  } finally {
    await context.close();
  }
});
