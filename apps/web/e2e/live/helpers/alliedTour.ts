import { expect, type Page } from "@playwright/test";
import { confirmInApp, uniqueName } from "./live";
import { message, openChannel, person, say, type AllianceWorld } from "./alliance";

const NOW = { timeout: 8_000 };
const composer = (page: Page) => page.locator('form[aria-label="Compose message"] input[type=text]');

const picture = (page: Page) =>
  page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 48;
    c.getContext("2d")!.fillRect(0, 0, 40, 48);
    return c.toDataURL("image/png").split(",")[1]!;
  }).then((b64) => Buffer.from(b64, "base64"));

const decoded = (page: Page, selector: string) =>
  expect
    .poll(() => page.$$eval(selector, (els) => els.length > 0 && els.every((e) => (e as HTMLImageElement).naturalWidth > 0)), { timeout: 20_000 })
    .toBe(true);

export interface Guest { page: Page; name: string }

/** Everything a text channel offers, used by `me` from another hub than the
 *  owner's while `other`, on the owner's, watches it arrive, and back. */
export async function tourText(w: AllianceWorld, me: Guest, other: Guest): Promise<void> {
  const [p, o] = [me.page, other.page];
  for (const x of [p, o]) await openChannel(x, w.text.name);

  // Mention: suggested by the list of who is in the channel, and drawn as one.
  await expect(person(p, other.name)).toBeVisible({ timeout: 15_000 });
  await composer(p).pressSequentially(`@${other.name.slice(0, 6)}`, { delay: 40 });
  await p.locator(".mention-popup-item", { hasText: other.name }).click();
  const called = uniqueName("called");
  await composer(p).pressSequentially(called);
  await composer(p).press("Enter");
  await expect(message(o, called)).toContainText(`@${other.name}`, NOW);

  // Edit, pin, unpin, delete.
  const edited = uniqueName("edited");
  await message(p, called).hover();
  await message(p, called).getByRole("button", { name: "Edit message" }).click();
  await p.locator(".message-edit input, .message-edit textarea").fill(edited);
  await p.locator(".message-edit input, .message-edit textarea").press("Enter");
  await expect(message(o, edited)).toHaveCount(1, NOW);
  await message(p, edited).hover();
  await message(p, edited).getByRole("button", { name: "Pin message", exact: true }).click();
  await o.getByTitle("Pinned messages").click();
  const pins = (x: Page) => x.getByRole("dialog", { name: /Pinned messages/ });
  await expect(pins(o).getByText(edited)).toBeVisible(NOW);
  await pins(o).getByRole("button", { name: "Close" }).click();
  await p.getByTitle("Pinned messages").click();
  await pins(p).getByRole("button", { name: "Unpin" }).first().click();
  await expect(pins(p).getByText(edited)).toHaveCount(0, NOW);
  await pins(p).getByRole("button", { name: "Close" }).click();

  // Search finds what the owner's hub holds.
  await p.getByRole("button", { name: "Search messages" }).click();
  await p.locator(".search-bar input").fill(edited);
  await expect(p.locator(".search-count")).toContainText("1", { timeout: 15_000 });
  await p.locator(".search-bar button").click();

  await message(p, edited).hover();
  await message(p, edited).getByRole("button", { name: "Delete message" }).click();
  await confirmInApp(p);
  await expect(message(o, edited)).toHaveCount(0, NOW);

  // The card says where someone comes from; the list and the messages do not.
  await person(p, other.name).click();
  const card = p.getByRole("dialog").filter({ hasText: other.name });
  await expect(card.getByText(`Member of ${w.host.name}`)).toBeVisible({ timeout: 15_000 });
  await p.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect(person(p, other.name)).not.toContainText(w.host.name);

  // A picture, a sticker of my own hub, a poll and an event.
  const caption = uniqueName("picture");
  await p.locator("form.input-area input[type=file]").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: await picture(p) });
  await say(p, caption);
  for (const x of [o, p]) {
    await expect(message(x, caption)).toHaveCount(1, { timeout: 15_000 });
    await decoded(x, ".message-attachment-img");
  }
  const stickers = await o.locator(".sticker-message-img").count();
  await p.getByRole("button", { name: "Stickers" }).click();
  await p.getByRole("tab", { name: "Home pack" }).click();
  await p.locator(".sticker-picker-popup .sticker-cell-btn").first().click();
  for (const x of [o, p]) await expect(x.locator(".sticker-message-img")).toHaveCount(stickers + 1, { timeout: 15_000 });
  await decoded(o, ".sticker-message-img");

  const question = uniqueName("Which");
  await p.getByRole("button", { name: "More actions" }).click();
  await p.getByRole("menuitem", { name: "Create poll" }).click();
  await p.getByPlaceholder("Ask a question…").fill(question);
  await p.getByPlaceholder("Option 1").fill("north");
  await p.getByPlaceholder("Option 2").fill("south");
  await p.getByRole("dialog").getByRole("button", { name: "Create poll" }).click();
  const poll = (x: Page) => x.locator(".poll-card", { hasText: question });
  await expect(poll(o)).toHaveCount(1, NOW);
  await poll(o).locator(".poll-option", { hasText: "south" }).click();
  await expect(poll(p)).toContainText("1 vote", NOW);
  await poll(p).locator(".poll-option", { hasText: "south" }).click();
  await expect(poll(o)).toContainText("2 votes", NOW);

  const raid = uniqueName("Raid");
  const events = (x: Page) => x.getByRole("dialog", { name: "Upcoming events" });
  await p.getByRole("button", { name: "Events", exact: true }).click();
  await p.getByRole("button", { name: "+ Create event" }).click();
  const form = p.getByRole("dialog", { name: "Create event" });
  await form.getByPlaceholder("Event title").fill(raid);
  await form.locator("#event-start").fill("2030-01-01T18:00");
  await form.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(events(p).getByText(raid)).toBeVisible(NOW);
  await events(p).getByRole("button", { name: "Going", exact: true }).click();
  await expect(events(p)).toContainText("1 going", NOW);
  await o.getByRole("button", { name: "Events", exact: true }).click();
  await expect(events(o).getByText(raid)).toBeVisible(NOW);
  await expect(events(o)).toContainText("1 going");
  for (const x of [o, p]) {
    await events(x).getByRole("button", { name: "Close" }).click();
    await expect(events(x)).toHaveCount(0);
  }
}

/** The same for a forum: post, edit, search, reply, pin, lock, delete. */
export async function tourForum(w: AllianceWorld, me: Guest, other: Guest): Promise<void> {
  const [p, o] = [me.page, other.page];
  for (const x of [p, o]) await openChannel(x, w.forum.name);
  const title = uniqueName("Guide");
  await p.getByRole("button", { name: /new post/i }).first().click();
  await p.getByPlaceholder(/title/i).fill(title);
  await p.locator("textarea").last().fill("first draft");
  await p.getByRole("button", { name: /^(post|publish|create post)$/i }).last().click();
  await expect(o.getByText(title).first()).toBeVisible(NOW);

  await openChannel(p, w.text.name);
  await openChannel(p, w.forum.name);
  await p.getByRole("searchbox", { name: "Search posts" }).or(p.getByRole("textbox", { name: "Search posts" })).fill(title);
  await expect(p.getByText(w.post)).toHaveCount(0, { timeout: 15_000 });
  for (const x of [p, o]) {
    await x.getByText(title).first().click();
    await expect(x.locator(".forum-post-title")).toContainText(title, { timeout: 15_000 });
  }

  const actions = p.locator(".forum-post-actions");
  await actions.getByRole("button", { name: "Edit" }).click();
  await p.locator(".forum-edit-post textarea").fill("second draft");
  await p.locator(".forum-edit-post").getByRole("button", { name: "Save" }).click();
  await expect(o.locator(".forum-post-body")).toContainText("second draft", NOW);

  const answer = uniqueName("nice");
  await o.getByPlaceholder("Write a reply…").fill(answer);
  await o.locator(".forum-reply-send").click();
  await expect(p.locator(".forum-reply", { hasText: answer })).toContainText(other.name, NOW);

  await actions.getByRole("button", { name: "Pin", exact: true }).click();
  await expect(o.locator(".forum-badge.pin")).toBeVisible(NOW);
  await actions.getByRole("button", { name: "Lock", exact: true }).click();
  await expect(o.locator(".forum-locked-banner")).toBeVisible(NOW);
  await actions.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(o.locator(".forum-locked-banner")).toHaveCount(0, NOW);

  await actions.getByRole("button", { name: "Delete" }).click();
  await confirmInApp(p);
  await expect(o.locator(".forum-post-body", { hasText: "second draft" })).toHaveCount(0, NOW);
}
