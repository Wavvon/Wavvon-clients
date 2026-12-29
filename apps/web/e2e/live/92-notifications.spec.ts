import { test, expect, type Page } from "@playwright/test";
import {
  channelButton, claimPrefsReload, createChannel, expectInHub, hubApi, newMemberPage, uniqueName,
} from "./helpers/live";

// P92 — notifications kept by the hub: the red mention count and the white
// dot (#704), the Activity panel (#705), the start summary with its divider
// (#706), and role / @everyone mentions (#707). A member is the one being
// notified; the owner writes, since only it may create the role.

interface Role { id: string; name: string }

// By the form, not the placeholder: replying changes the placeholder.
const composerOf = (page: Page) => page.getByRole("form", { name: "Compose message" }).getByRole("textbox");

async function openChannel(page: Page, name: string) {
  await channelButton(page, name).click();
  await expect(composerOf(page)).toBeVisible({ timeout: 15000 });
}

async function send(page: Page, text: string) {
  await composerOf(page).fill(text);
  await composerOf(page).press("Enter");
  await expect(page.locator(".message-row", { hasText: text }).last()).toBeVisible({ timeout: 15000 });
}

/** Types `@query`, picks the suggestion named `pick`, then sends with `rest`. */
async function sendMention(page: Page, query: string, pick: string, rest: string) {
  const composer = composerOf(page);
  await composer.fill("");
  await composer.pressSequentially(`@${query}`);
  const item = page.locator(".mention-popup-item", { hasText: pick }).first();
  await expect(item).toBeVisible({ timeout: 10000 });
  await item.click();
  await composer.pressSequentially(` ${rest}`);
  await composer.press("Enter");
  await expect(page.locator(".message-row", { hasText: rest }).last()).toBeVisible({ timeout: 15000 });
}

// The composer's @query stops at a hyphen, and uniqueName has two; earlier
// runs leave look-alikes behind, so the typed query must be unique on its own.
const plainName = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

function mentionPill(page: Page, channel: string) {
  return channelButton(page, channel).locator(".channel-mention-pill");
}

async function pubkeyOf(owner: Page, name: string): Promise<string> {
  const users = await hubApi<Array<{ public_key: string; display_name: string | null }>>(owner, "/users");
  const u = users.find((x) => x.display_name === name);
  expect(u, `${name} in /users`).toBeTruthy();
  return u!.public_key;
}

test("mentions, replies and role mentions count in red, survive a reload and list in Activity", async ({ page, browser }) => {
  test.setTimeout(180000);
  await page.goto("/");
  await expectInHub(page);

  // First, so that a reload on an empty hub opens this one and leaves busy unread.
  const parking = await createChannel(page, uniqueName("parking"));
  const busy = await createChannel(page, uniqueName("busy"));
  const roleName = plainName("Raiders");
  const role = await hubApi<Role>(page, "/roles", {
    method: "POST",
    body: { name: roleName, permissions: ["messages.send"], priority: 4, mentionable: true },
  });

  const memberName = plainName("Reader");
  const { context, page: member } = await newMemberPage(browser, memberName);
  try {
    await hubApi(page, `/users/${await pubkeyOf(page, memberName)}/roles/${role.id}`, { method: "PUT" });
    // No reload: roles_updated tells both clients (#586), so the owner's
    // composer offers the new role and the member's live count knows it holds it.
    await openChannel(member, busy);
    const anchor = `anchor ${uniqueName("a")}`;
    await send(member, anchor);
    await openChannel(member, parking);

    // A member is not offered @everyone; the owner is.
    await composerOf(member).pressSequentially("@every");
    await expect(member.locator(".mention-popup-item", { hasText: "@everyone" })).toHaveCount(0);
    await composerOf(member).fill("");
    await openChannel(page, busy);
    await composerOf(page).pressSequentially("@every");
    await expect(page.locator(".mention-popup-item", { hasText: "@everyone" })).toBeVisible({ timeout: 10000 });
    await composerOf(page).fill("");

    // A plain message: a white dot, no number.
    await send(page, `plain ${uniqueName("p")}`);
    await expect(channelButton(member, busy).locator(".channel-unread-dot")).toBeVisible({ timeout: 15000 });
    await expect(mentionPill(member, busy)).toHaveCount(0);

    // A mention, a reply and a mention of a role the member holds: 3 in red.
    await sendMention(page, memberName, memberName, `ping ${uniqueName("m")}`);
    await expect(mentionPill(member, busy)).toHaveText("1", { timeout: 15000 });

    const row = page.locator(".message-row", { hasText: anchor }).first();
    await row.hover();
    await row.getByRole("button", { name: "Reply", exact: true }).click();
    const replyText = `answer ${uniqueName("r")}`;
    await send(page, replyText);
    await expect(mentionPill(member, busy)).toHaveText("2", { timeout: 15000 });

    await sendMention(page, roleName, `@${roleName}`, `raid ${uniqueName("g")}`);
    await expect(mentionPill(member, busy)).toHaveText("3", { timeout: 15000 });
    await expect(member.locator(".top-bar .hub-unread-pill.mention").first()).toBeVisible();

    // The counts come from the hub: a reload keeps them.
    await claimPrefsReload(member);
    await member.reload();
    await expect(composerOf(member)).toBeVisible({ timeout: 30000 });
    await expect(mentionPill(member, busy)).toHaveText("3", { timeout: 20000 });

    // Activity lists all three, newest first, with the reply's quote.
    await member.getByRole("button", { name: "Activity", exact: true }).click();
    const panel = member.getByRole("dialog", { name: "Activity" });
    await expect(panel).toBeVisible();
    const items = panel.locator(".activity-item");
    await expect(items).toHaveCount(3, { timeout: 15000 });
    await expect(items.nth(0).locator(".activity-kind")).toHaveText(`@${roleName}`);
    await expect(items.nth(1).locator(".activity-kind")).toHaveText("replied to you");
    await expect(items.nth(1).locator(".activity-item-quote")).toContainText(anchor);
    await expect(items.nth(2).locator(".activity-kind")).toHaveText("mentioned you");
    await expect(items.first().locator(".activity-item-where")).toContainText(`#${busy}`);

    await panel.getByRole("button", { name: "Replies", exact: true }).click();
    await expect(items).toHaveCount(1);
    await panel.getByRole("button", { name: "All", exact: true }).click();

    // A click opens the message's channel.
    await items.nth(1).click();
    await expect(panel).toBeHidden();
    await expect(member.locator(".message-row", { hasText: replyText }).first()).toBeVisible({ timeout: 15000 });
    // Both mentions read as the member's own (#750: a name with capitals was
    // never highlighted on web).
    await expect(member.locator(".message-row", { hasText: "ping" }).locator(".mention-self")).toHaveText(`@${memberName}`);
    await expect(member.locator(".message-row", { hasText: "raid" }).locator(".mention-self")).toHaveText(`@${roleName}`);

    // Opening the channel read everything in it.
    await expect(mentionPill(member, busy)).toHaveCount(0, { timeout: 15000 });

    // Mark all read empties the unread list and the counts.
    await openChannel(member, parking);
    await sendMention(page, memberName, memberName, `again ${uniqueName("n")}`);
    await expect(mentionPill(member, busy)).toHaveText("1", { timeout: 15000 });
    await member.getByRole("button", { name: "Activity", exact: true }).click();
    await expect(panel.locator(".activity-item-dot")).toHaveCount(1, { timeout: 15000 });
    await panel.getByRole("button", { name: "Mark all as read" }).click();
    await expect(panel.locator(".activity-item-dot")).toHaveCount(0, { timeout: 15000 });
    await member.keyboard.press("Escape");
    await expect(mentionPill(member, busy)).toHaveCount(0, { timeout: 15000 });
  } finally {
    await context.close();
  }
});

test("the start summary counts what arrived while the client was closed, and the channel shows the away divider", async ({ page, browser }) => {
  test.setTimeout(180000);
  await page.goto("/");
  await expectInHub(page);
  const channel = await createChannel(page, uniqueName("away"));
  const parking = await createChannel(page, uniqueName("idle"));

  const memberName = plainName("Sleeper");
  const { context, page: member } = await newMemberPage(browser, memberName);
  try {
    await openChannel(member, channel);
    await send(member, `before ${uniqueName("b")}`);
    await openChannel(member, parking);
    // A synced setting the home hub holds, for the start below to differ from.
    const pushed = member.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes("prefs") && r.ok(), { timeout: 30000 });
    await member.evaluate(() => localStorage.setItem(`wavvon:acct:${localStorage.getItem("wavvon:active_account_id")}:wavvon.hideBirthdays`, "false"));
    await pushed;
    await member.waitForTimeout(500);
    // The member closes the client; the heartbeat stops at pagehide.
    await member.close();
    await page.waitForTimeout(1500);
    await openChannel(page, channel);
    await sendMention(page, memberName, memberName, `while away ${uniqueName("w")}`);

    // Another device changed a synced setting meanwhile, so the start's prefs
    // pull reloads the page once (#751): the summary must survive that. The
    // difference is made on this side, so the browser must not remember having
    // agreed on the other value: it would be a change of its own, to send.
    const again = await context.newPage();
    await again.addInitScript(() => {
      if (sessionStorage.getItem("p92.seeded")) return;
      sessionStorage.setItem("p92.seeded", "1");
      const acct = localStorage.getItem("wavvon:active_account_id");
      localStorage.setItem(`wavvon:acct:${acct}:wavvon.hideBirthdays`, "true");
      localStorage.removeItem(`wavvon:acct:${acct}:wavvon:prefs_agreed`);
    });
    let loads = 0;
    again.on("load", () => { loads += 1; });
    await again.goto("/");
    await expect(composerOf(again)).toBeVisible({ timeout: 30000 });
    const notice = again.locator(".away-notice");
    await expect(notice).toBeVisible({ timeout: 20000 });
    expect(loads, "the prefs pull reloaded the page").toBe(2);
    await expect(notice).toContainText("While you were away");
    await expect(notice).toContainText("1 mention and 0 replies in 1 hub");

    await notice.getByRole("button", { name: "Open Activity" }).click();
    await expect(again.getByRole("dialog", { name: "Activity" })).toBeVisible();
    await again.keyboard.press("Escape");
    await expect(notice).toBeHidden();

    await openChannel(again, channel);
    await expect(again.locator(".day-separator-label", { hasText: "New since you were away" })).toBeVisible({ timeout: 15000 });
  } finally {
    await context.close();
  }
});

test("a display name with a space is mentioned whole: counted, listed and highlighted (#750)", async ({ page, browser }) => {
  test.setTimeout(180000);
  await page.goto("/");
  await expectInHub(page);
  const busy = await createChannel(page, uniqueName("spaced"));
  const parking = await createChannel(page, uniqueName("rest"));

  // The first word is unique, since the composer's @query stops at the space.
  const first = plainName("Sky");
  const memberName = `${first} Walker`;
  const { context, page: member } = await newMemberPage(browser, memberName);
  try {
    await openChannel(member, parking);
    await openChannel(page, busy);
    // The owner's page learns the new member's name from the roster.
    await claimPrefsReload(page);
    await page.reload();
    await expectInHub(page);
    await openChannel(page, busy);
    await sendMention(page, first, memberName, `hello ${uniqueName("h")}`);
    await expect(page.locator(".message-row", { hasText: "hello" }).locator(".mention")).toHaveText(`@${memberName}`);

    await expect(mentionPill(member, busy)).toHaveText("1", { timeout: 15000 });
    await member.getByRole("button", { name: "Activity", exact: true }).click();
    const panel = member.getByRole("dialog", { name: "Activity" });
    await expect(panel.locator(".activity-item").first().locator(".activity-kind")).toHaveText("mentioned you", { timeout: 15000 });
    await panel.locator(".activity-item").first().click();
    await expect(member.locator(".message-row", { hasText: "hello" }).locator(".mention-self")).toHaveText(`@${memberName}`, { timeout: 15000 });
  } finally {
    await context.close();
  }
});
