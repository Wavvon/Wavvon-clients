import { test, expect, type Page } from "@playwright/test";
import { openHubAdminSection } from "../helpers/settings";
import { channelButton, confirmInApp, createChannel, expectInHub, hubApi, listRow, newMemberPage, openSettingRow, uniqueName } from "./helpers/live";

// P18 — admin features ported from desktop: audit log, hub icon library,
// alliances, entry requirements (lobby/challenge/ban lists), and per-channel bans. Each is
// gated on admin (the owner session is admin).

async function openAdminTab(page: Page, tab: string) {
  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Hub settings" }).click();
  await openHubAdminSection(page, tab);
}

test("audit log opens on the newest event, written as a sentence", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  // The suite has generated plenty of audit activity by now, so a log that
  // opened on its oldest page (Wavvon-server#189) would not show this one.
  const channel = uniqueName("audited");
  await createChannel(page, channel);
  await openAdminTab(page, "Audit log");
  await expect(page.getByRole("heading", { name: "Activity log" })).toBeVisible();
  await expect(page.locator(".md-table-row").first()).toContainText(`created #${channel}`, { timeout: 10000 });
});

test("create and delete a hub SVG icon", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openAdminTab(page, "Icons");
  await expect(page.getByRole("heading", { name: "Emoji", exact: true })).toBeVisible();
  // The channel-icon library is a second level of the Emoji page.
  await page.getByRole("button", { name: "Channel icons ›" }).click();
  await expect(page.getByRole("heading", { name: "Channel icons", exact: true })).toBeVisible();

  const iconName = uniqueName("star");
  const add = await openSettingRow(page, "Add an icon");
  await add.getByPlaceholder("Icon name").fill(iconName);
  await add.getByText("Advanced: paste SVG markup").click();
  await add.getByLabel("SVG markup").fill('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>');
  await add.getByRole("button", { name: "Add icon" }).click();

  // Each icon is its own row, and Delete is in the form it opens to.
  const card = await openSettingRow(page, iconName);
  await card.getByRole("button", { name: "Delete" }).click();
  await confirmInApp(page);
  await expect(card).toBeHidden({ timeout: 10000 });
});

test("alliance: create, share a channel, unshare, leave", async ({ page }) => {
  test.setTimeout(60000);
  await page.goto("/");
  await expectInHub(page);

  // A channel to share into the alliance.
  const chan = uniqueName("shared");
  await createChannel(page, chan);

  await openAdminTab(page, "Alliances");
  await expect(page.getByRole("heading", { name: "Alliances", exact: true })).toBeVisible();

  // H-Alleanze: "+ Add alliance" opens a menu, and its first item the name field.
  const name = uniqueName("Pact");
  await page.getByRole("button", { name: "+ Add alliance" }).click();
  await page.getByRole("menuitem", { name: /Create a new alliance/ }).click();
  await page.getByPlaceholder("Alliance name").fill(name);
  await page.getByRole("button", { name: "Create", exact: true }).click();

  // Creating opens the new alliance's own page (H-Alleanza).
  await expect(page.locator(".settings-page-title")).toHaveText(name, { timeout: 10000 });

  // Back on the list, the alliance is one of this hub's.
  await page.locator(".settings-back").click();
  const row = listRow(page, name);
  await expect(row).toBeVisible({ timeout: 10000 });
  await row.click();
  await expect(page.locator(".settings-page-title")).toHaveText(name, { timeout: 10000 });

  // Share the channel. The option label carries the channel's "# " prefix.
  const channels = page.locator(".vs-group", { has: page.getByRole("heading", { name: /^Channels you share/ }) });
  await expect(channels.getByText("No channels shared yet.")).toBeVisible({ timeout: 10000 });
  await channels.getByRole("button", { name: "+ Add a channel" }).click();
  await channels.getByLabel("+ Add a channel").selectOption({ label: `# ${chan}` });
  await channels.getByRole("button", { name: "Share", exact: true }).click();
  const shared = listRow(page, chan);
  await expect(shared).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("heading", { name: "Channels you share · 1", exact: true })).toBeVisible();

  // The hub agrees it is shared.
  const alliances = await hubApi<Array<{ id: string; name: string }>>(page, "/alliances");
  const alliance = alliances.find((a) => a.name === name)!;
  const sharedNow = await hubApi<Array<{ channel_name: string }>>(page, `/alliances/${alliance.id}/channels`);
  expect(sharedNow.map((s) => s.channel_name)).toContain(chan);

  // Unshare it.
  await shared.getByRole("button", { name: "Remove" }).click();
  await expect(channels.getByText("No channels shared yet.")).toBeVisible({ timeout: 10000 });

  // Alliance roles (Wavvon-clients#591): Alleati first, a new role saved
  // through the draft and pushed to the hub, then removed from its editor.
  const info = await hubApi<{ capabilities?: string[] }>(page, "/info");
  if (info.capabilities?.includes("alliance.roles")) {
    const roles = page.locator(".vs-group", { has: page.getByRole("heading", { name: "Alliance roles", exact: true }) });
    await expect(roles.getByText("Anyone arriving from an alliance hub")).toBeVisible({ timeout: 10000 });
    const role = uniqueName("Pilot").slice(0, 40);
    await roles.getByRole("button", { name: "+ New alliance role" }).click();
    await roles.getByPlaceholder("New role").fill(role);
    await saveDraft(page);
    const roleRow = roles.locator(".lk-role-row", { hasText: role });
    await expect(roleRow).toContainText("0 members here · 0 across the alliance", { timeout: 10000 });
    const listed = await hubApi<Array<{ name: string }>>(page, `/alliances/${alliance.id}/roles`);
    expect(listed.map((r) => r.name)).toContain(role);
    await roleRow.getByRole("button", { name: "Edit" }).click();
    await roleRow.getByRole("button", { name: "Remove" }).click();
    await confirmInApp(page);
    await expect(roleRow).toBeHidden({ timeout: 10000 });
  }

  // Leave the alliance: back to the list, and it is no longer there.
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await confirmInApp(page);
  await expect(page.getByRole("heading", { name: /^Your alliances/ })).toBeVisible({ timeout: 10000 });
  await expect(listRow(page, name)).toBeHidden({ timeout: 10000 });
});

// Hub settings are a draft until the page's one Save (Wavvon-clients#567).
async function saveDraft(page: Page) {
  const notice = page.locator(".settings-save-notice");
  await notice.getByRole("button", { name: "Save", exact: true }).click();
  await expect(notice).toContainText("Saved", { timeout: 10000 });
}

test("entry requirements: the challenge mode reaches the hub", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openAdminTab(page, "Entry requirements");
  await expect(page.getByRole("heading", { name: "Who can join", exact: true })).toBeVisible();

  // The form cannot read the mode back, but /info publishes it.
  const mode = page.getByLabel("Mode", { exact: true });
  const published = async () => (await hubApi<{ challenge_mode: string }>(page, "/info")).challenge_mode;
  await mode.selectOption("click");
  await saveDraft(page);
  await expect.poll(published, { timeout: 10000 }).toBe("click");
  await mode.selectOption("off");
  await saveDraft(page);
  await expect.poll(published, { timeout: 10000 }).toBe("off");
});

test("the ban page holds the followed ban lists and the exceptions", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openAdminTab(page, "Bans");
  // Whether our own list is published comes from the hub, so a switch that
  // renders says little; the sections and their add controls are what must
  // be reachable.
  await expect(page.getByRole("heading", { name: "Other hubs' ban lists", exact: true })).toBeVisible();
  await expect(page.getByPlaceholder("A list's address")).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("heading", { name: "Exceptions", exact: true })).toBeVisible();
  await expect(page.getByPlaceholder("Public key")).toBeVisible();
});

test("channel bans: ban and unban a real member", async ({ page, browser }) => {
  test.setTimeout(90000);
  await page.goto("/");
  await expectInHub(page);

  // The ban target must be a real user (FK constraint), so onboard one.
  const memberName = uniqueName("Banned");
  const { context } = await newMemberPage(browser, memberName);
  try {
    const channel = uniqueName("banch");
    await createChannel(page, channel);
    const row = channelButton(page, channel);
    await row.hover();
    await row.getByRole("button", { name: "Channel settings" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Bans", exact: true }).click();

    // The bans tab picks the target from the member list (a select), not a
    // raw pubkey field, when the caller (App.tsx) supplies the users prop.
    await dialog.getByLabel("User to ban").selectOption({ label: memberName });
    await dialog.getByRole("button", { name: "Ban", exact: true }).click();

    // The ban entry renders with an Unban button (pubkey is formatted, so
    // target the button rather than matching the key text).
    const unban = dialog.getByRole("button", { name: "Unban" });
    await expect(unban).toBeVisible({ timeout: 10000 });
    await unban.click();
    await expect(dialog.getByText("No one is banned from this channel.")).toBeVisible({ timeout: 10000 });

    // Confirm via API too.
    const channels = await hubApi<Array<{ id: string; name: string }>>(page, "/channels");
    const ch = channels.find((c) => c.name === channel)!;
    const bans = await hubApi<unknown[]>(page, `/channels/${ch.id}/bans`);
    expect(bans.length).toBe(0);
  } finally {
    await context.close();
  }
});

// The moderation queue. Hoisted into packages/ui 2026-09-08 so desktop could
// have it too, and it had no e2e coverage on either side until then — a
// shared component reached through two different transports is exactly the
// thing worth mounting for real once.
test("the moderation tab shows the content report queue", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openAdminTab(page, "Reports");

  // The empty line is drawn only once the hub answered: an error renders
  // instead, and loading says so. Nobody has reported anything on this hub.
  await expect(page.getByRole("heading", { name: "Reported messages · 0", exact: true })).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("No pending reports.", { exact: true })).toBeVisible({ timeout: 10000 });

});

// Overview waits for the page's Save (Wavvon-clients#567). Read back from the
// hub, not from the page, so a save that never left the client cannot pass.
test("overview saves a change on Save", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openAdminTab(page, "Behaviour");

  const select = page.getByLabel("Name colour", { exact: true });
  const before = await select.inputValue();
  const next = before === "none" ? "role_over_user" : "none";
  await select.selectOption(next);
  await saveDraft(page);
  await expect
    .poll(async () => (await hubApi<{ name_color_mode: string }>(page, "/hub/settings")).name_color_mode)
    .toBe(next);

  // Put it back for the specs that follow.
  await select.selectOption(before);
  await saveDraft(page);
  await expect
    .poll(async () => (await hubApi<{ name_color_mode: string }>(page, "/hub/settings")).name_color_mode)
    .toBe(before);
});
