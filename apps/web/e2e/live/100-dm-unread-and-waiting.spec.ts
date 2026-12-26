import { test, expect, type Page } from "@playwright/test";
import { chooseHomeHub, createChannel, expectInHub, hubApi, HUB_URL, newMemberPage, uniqueName } from "./helpers/live";

async function writeTo(page: Page, memberName: string, text: string) {
  await page.locator("li.user-list-item", { hasText: memberName }).click({ button: "right" });
  await page.locator(".context-menu").getByText("Direct message").click();
  const composer = page.getByPlaceholder("Write a message");
  await composer.fill(text);
  await composer.press("Enter");
}

async function ownerName(page: Page): Promise<string> {
  return (await hubApi<{ display_name: string | null }>(page, "/me")).display_name ?? "";
}

const dmButton = (page: Page) => page.getByTitle("Direct Messages").first();

test("a DM that came while the app was closed is unread, until it is read", async ({ page, browser }) => {
  test.setTimeout(120000);
  await page.goto("/");
  await expectInHub(page);
  const memberName = uniqueName("Away");
  const { context, page: member } = await newMemberPage(browser, memberName);
  try {
    await hubApi(page, "/channels", { method: "POST", body: { name: uniqueName("dmspec") } });
    await page.reload();
    await expectInHub(page);
    await member.goto("about:blank");
    const text = `while-away ${Date.now()}`;
    await writeTo(page, memberName, text);
    await expect(page.getByText(text).first()).toBeVisible({ timeout: 10000 });

    await member.goto("/");
    await expectInHub(member);
    await expect(dmButton(member)).toHaveText("1", { timeout: 20000 });
    await dmButton(member).click();
    const row = member.locator("li.channel-item", { hasText: await ownerName(page) });
    await expect(row).toHaveClass(/unread/);
    await row.click();
    await expect(member.getByText(text).first()).toBeVisible({ timeout: 10000 });
    await expect(row).not.toHaveClass(/unread/);

    await member.reload();
    await expectInHub(member);
    await dmButton(member).click();
    await expect(row).toBeVisible({ timeout: 20000 });
    await member.waitForTimeout(2000);
    await expect(row).not.toHaveClass(/unread/);
  } finally {
    await context.close();
  }
});

test("a DM to someone with no home hub is refused, and goes once they choose one", async ({ page, browser }) => {
  test.setTimeout(120000);
  await page.goto("/");
  await expectInHub(page);
  const memberName = uniqueName("Waiting");
  const { context, page: member } = await newMemberPage(browser, memberName, undefined, undefined, { homeHub: false });
  try {
    await hubApi(page, "/channels", { method: "POST", body: { name: uniqueName("dmspec") } });
    await page.reload();
    await expectInHub(page);
    const text = `waiting ${Date.now()}`;
    await writeTo(page, memberName, text);
    await expect(page.getByText("has no home hub, so direct messages can't reach them").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole("dialog", { name: "Not encrypted" })).not.toBeVisible();
    const composer = page.getByPlaceholder("Write a message");
    await expect(composer).toHaveValue(text);

    await chooseHomeHub(member);
    // The key goes out just after the list; a message before it asks to go unencrypted.
    const memberId = (await hubApi<{ public_key: string }>(member, "/me")).public_key;
    await expect(async () => {
      expect(JSON.stringify(await hubApi(page, `/identity/${memberId}/device-keys`))).toContain("dh_pubkey");
    }).toPass({ timeout: 20000 });
    await composer.press("Enter");
    await expect(composer).toHaveValue("", { timeout: 10000 });
    // The wizard sits over the settings page: leave both. No reload.
    for (let i = 0; i < 3 && !(await dmButton(member).isVisible()); i++) await member.keyboard.press("Escape");
    await dmButton(member).click();
    const row = member.locator("li.channel-item", { hasText: await ownerName(page) });
    await expect(row).toBeVisible({ timeout: 20000 });
    await row.click();
    await expect(member.getByText(text).first()).toBeVisible({ timeout: 10000 });
  } finally {
    await context.close();
  }
});

test("a message that does not open is said to its sender", async ({ page, browser }) => {
  test.setTimeout(120000);
  await page.goto("/");
  await expectInHub(page);
  const memberName = uniqueName("Lost");
  const { context, page: member } = await newMemberPage(browser, memberName);
  try {
    await hubApi(page, "/channels", { method: "POST", body: { name: uniqueName("dmspec") } });
    await page.reload();
    await expectInHub(page);
    const stamp = Date.now();
    const send = async (from: Page, text: string) => {
      const composer = from.getByPlaceholder("Write a message");
      await composer.fill(text);
      await composer.press("Enter");
      await expect(from.getByText(text).first()).toBeVisible({ timeout: 10000 });
    };
    // There and back: from here on the keys follow from both sides' messages.
    await writeTo(page, memberName, `one ${stamp}`);
    await dmButton(member).click();
    await member.locator("li.channel-item", { hasText: await ownerName(page) }).click();
    await expect(member.getByText(`one ${stamp}`).first()).toBeVisible({ timeout: 10000 });
    await send(member, `two ${stamp}`);
    await expect(page.getByText(`two ${stamp}`).first()).toBeVisible({ timeout: 10000 });
    await send(page, `three ${stamp}`);
    await expect(member.getByText(`three ${stamp}`).first()).toBeVisible({ timeout: 10000 });

    // The member's device loses its message keys.
    const lost = await member.evaluate(async () => {
      let lost = 0;
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open(name!); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
        for (const store of db.objectStoreNames) {
          await new Promise<void>((ok) => {
            const tx = db.transaction(store, "readwrite");
            tx.objectStore(store).openKeyCursor().onsuccess = (e) => {
              const cursor = (e.target as IDBRequest<IDBCursor | null>).result;
              if (!cursor) return;
              if (/dr3(prev)?\//.test(String(cursor.key))) { tx.objectStore(store).delete(cursor.key); lost++; }
              cursor.continue();
            };
            tx.oncomplete = () => ok();
          });
        }
        db.close();
      }
      return lost;
    });
    expect(lost).toBeGreaterThan(0);

    await send(page, `four ${stamp}`);
    await expect(member.getByText("This message could not be decrypted.")).toBeVisible({ timeout: 10000 });
    const badge = page.getByText("⚠ Could not be opened");
    await expect(badge).toHaveCount(1, { timeout: 15000 });
    await expect(page.locator(".message", { has: badge })).toContainText(`four ${stamp}`);
    await expect(page.getByText("I could not open a message")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("a refused channel says why without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await expectInHub(page);
  const name = await createChannel(page, uniqueName("taken"), "Text");
  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Create…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("channel-name").fill(name);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  const alert = dialog.getByRole("alert");
  await expect(alert).toBeInViewport({ ratio: 1, timeout: 10000 });
  // In the viewport says nothing about what lies on top of it.
  expect(await alert.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [r.top + 2, r.bottom - 2].every((y) => el.contains(document.elementFromPoint(r.left + r.width / 2, y)));
  })).toBe(true);
});

test("joining keeps the pasted link, code included", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await page.locator(".top-bar-hubs:visible").click();
  await page.getByRole("dialog", { name: "Your hubs" }).getByRole("button", { name: "Join a hub" }).click();
  const field = page.getByRole("dialog", { name: "Join a hub" }).getByRole("textbox");
  const link = `wavvon://${new URL(HUB_URL).host}/wrong-code`;
  await expect(page.getByRole("dialog", { name: "Join a hub" }).getByRole("button", { name: "Join hub", exact: true })).toBeDisabled();
  await field.fill(link);
  await expect(field).toHaveValue(link);
});
