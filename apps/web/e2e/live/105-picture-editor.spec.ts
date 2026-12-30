import { test, expect, type Page } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub, hubApi, newMemberPage, uniqueName } from "./helpers/live";

// P105 — a picture is placed by the person who uploads it, and what is
// transparent stays so (clients#1230): both upload paths saved JPEG, and a
// round logo came out in a black frame.

/** A red disc on nothing, wider than tall. */
async function logo(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 400;
    c.height = 200;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#d02020";
    ctx.arc(200, 100, 100, 0, Math.PI * 2);
    ctx.fill();
    return c.toDataURL("image/png").split(",")[1];
  });
  return Buffer.from(b64, "base64");
}

/** RGBA at a point of a picture, given as parts of its width and height. */
const pixel = (page: Page, url: string, x: number, y: number) =>
  page.evaluate(async ([url, x, y]) => {
    const img = new Image();
    img.src = url as string;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(Math.floor((x as number) * c.width), Math.floor((y as number) * c.height), 1, 1).data];
  }, [url, x, y] as const);

test("a logo is shrunk, moved and saved with its transparency", async ({ browser }) => {
  test.setTimeout(90000);
  const { context, page } = await newMemberPage(browser, uniqueName("Picture"));
  try {
    await page.locator(".user-menu-trigger:visible").click();
    await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
    await openSettingsSection(page, "Profile");
    await page.locator("#profile-context-select").selectOption({ index: 1 });
    const file = { name: "logo.png", mimeType: "image/png", buffer: await logo(page) };
    const input = page.locator('.image-picker input[type="file"]').first();
    const editor = page.getByRole("dialog", { name: "Place your picture" });
    const card = page.locator(".pc-avatar img.avatar-img");

    await page.getByRole("button", { name: "Change avatar" }).click();
    await input.setInputFiles(file);
    await expect(editor).toBeVisible();
    await editor.getByRole("button", { name: "Cancel" }).click();
    await expect(editor).toHaveCount(0);
    await expect(card).toHaveCount(0);

    if (!(await input.count())) await page.getByRole("button", { name: "Change avatar" }).click();
    await input.setInputFiles(file);
    const zoom = editor.getByRole("slider", { name: "Size" });
    const at = async () => Number(await zoom.inputValue());
    const stage = editor.getByRole("group");
    // Wheel, keyboard and the way back.
    await stage.hover();
    await page.mouse.wheel(0, -300);
    await expect.poll(at).toBeGreaterThan(0.1);
    const box = (await stage.boundingBox())!;
    await page.mouse.move(box.x + 100, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + 100, { steps: 4 });
    await page.mouse.up();
    await page.screenshot({ path: process.env.WAVVON_SHOTS ? `${process.env.WAVVON_SHOTS}/editor.png` : undefined });
    await editor.getByRole("button", { name: "Automatic fit" }).click();
    await expect.poll(at).toBeCloseTo(0, 1);
    await stage.focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press("-");
    await expect.poll(at).toBeLessThan(-0.4);
    for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowLeft");
    await editor.getByRole("button", { name: "Use this picture" }).click();
    await expect(editor).toHaveCount(0);

    await expect(card).toBeVisible();
    await page.locator(".settings-save-dock").getByRole("button", { name: /^Save/ }).click();
    await expect.poll(async () => (await hubApi<{ avatar: string | null }>(page, "/me")).avatar ?? "", { timeout: 15000 }).toMatch(/^data:image\/(webp|png)/);
    const saved = (await hubApi<{ avatar: string }>(page, "/me")).avatar;
    expect((await pixel(page, saved, 0.02, 0.02))[3]).toBe(0);
    const middle = await pixel(page, saved, 0.5, 0.5);
    expect(middle[3]).toBe(255);
    expect(middle[0]).toBeGreaterThan(150);
  } finally {
    await context.close();
  }
});

test("a cover that compresses badly is made small enough to save", async ({ browser }) => {
  test.setTimeout(90000);
  const { context, page } = await newMemberPage(browser, uniqueName("Cover"));
  try {
    await page.locator(".user-menu-trigger:visible").click();
    await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
    await openSettingsSection(page, "Profile");
    await page.locator("#profile-context-select").selectOption({ index: 1 });
    // Noise with holes in it, which no JPEG or WebP makes small.
    const b64 = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 960;
      c.height = 240;
      const ctx = c.getContext("2d")!;
      const noise = ctx.createImageData(c.width, c.height);
      for (let i = 0; i < noise.data.length; i++) noise.data[i] = Math.random() * 256;
      ctx.putImageData(noise, 0, 0);
      return c.toDataURL("image/png").split(",")[1];
    });
    await page.locator(".pc-cover-controls .hce-pen").click();
    await page.locator('.pc-cover-panel input[type="file"]').setInputFiles({ name: "noise.png", mimeType: "image/png", buffer: Buffer.from(b64, "base64") });
    await page.getByRole("dialog", { name: "Place your picture" }).getByRole("button", { name: "Use this picture" }).click();
    await page.locator(".settings-save-dock").getByRole("button", { name: /^Save/ }).click();
    const cover = async () => (await hubApi<{ cover: string | null }>(page, "/me")).cover ?? "";
    await expect.poll(async () => (await cover()).slice(0, 11), { timeout: 15000 }).toBe("data:image/");
    expect((await cover()).length).toBeLessThanOrEqual(400_000);
  } finally {
    await context.close();
  }
});
