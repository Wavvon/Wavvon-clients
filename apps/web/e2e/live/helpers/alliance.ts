import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { confirmInApp, newMemberPage, uniqueName } from "./live";

interface AlliedHub { url: string; name: string; invite: string }

/** Three hubs of one alliance and the channels they share, built by the
 *  cross-hub harness (e2e-topology's `alliancebrowser` stage). No single hub
 *  can stand in for it, so the specs skip without it. */
export interface AllianceWorld {
  host: AlliedHub;
  home: AlliedHub;
  third: AlliedHub;
  text: { id: string; name: string };
  voice: { id: string; name: string };
  /** One forum on the host, another on the home hub. */
  forum: { id: string; name: string };
  forum2: { id: string; name: string };
  /** A text channel only the alliance role Officers may read. */
  officers: { id: string; name: string };
  /** A soundboard clip the host and the home hub both have. */
  clip: string;
  post: string;
  reply: string;
  /** Stops and starts the host hub, gives and takes the role on the home hub. */
  control: string;
}

export const WORLD: AllianceWorld | null = process.env.WAVVON_E2E_ALLIANCE
  ? (JSON.parse(process.env.WAVVON_E2E_ALLIANCE) as AllianceWorld)
  : null;
export const NO_ALLIANCE = "no alliance set up: run e2e-topology's alliancebrowser stage";

export const hostHub = (what: "stop" | "start") => fetch(`${WORLD!.control}/${what}`);
export const thirdHub = (what: "stop" | "start") => fetch(`${WORLD!.control}/${what}?hub=third`);

/** The home hub gives its member `name` the role Officers, or takes it back. */
export async function officer(name: string, holds: boolean): Promise<void> {
  const res = await fetch(`${WORLD!.control}/officer?holds=${holds}&name=${encodeURIComponent(name)}`);
  expect(res.ok, await res.text()).toBe(true);
}

/** A role opens and closes a channel for someone who is looking. */
export async function roleOpensAndCloses(page: Page, name: string): Promise<void> {
  const channel = WORLD!.officers.name;
  const composer = page.locator("form[aria-label=\"Compose message\"] input[type=text]");
  await expect(row(page, channel)).toBeDisabled({ timeout: 20_000 });
  await officer(name, true);
  await expect(row(page, channel)).toBeEnabled({ timeout: 5_000 });
  await openChannel(page, channel);
  const text = uniqueName("order");
  await say(page, text);
  await expect(message(page, text)).toHaveCount(1);
  await officer(name, false);
  await expect(row(page, channel)).toBeDisabled({ timeout: 5_000 });
  await expect(message(page, text)).toHaveCount(0);
  await expect(composer).toHaveCount(0);
}

const ask = async (path: string, query: Record<string, string>) => {
  const res = await fetch(`${WORLD!.control}/${path}?${new URLSearchParams(query)}`);
  expect(res.ok, await res.text()).toBe(true);
};
/** What the host lets everyone from an ally do in one of its channels. */
export const permit = (channel: string, permission: string, ok: boolean) => ask("permit", { channel, permission, ok: String(ok) });
/** The guest hub takes another name. */
export const renameHome = (name: string) => ask("rename", { name });
/** The third hub, or the host, puts one of its own members out. */
export const expel = (name: string, hub: "third" | "host" = "third") => ask("expel", { name, hub });
/** The host makes a text channel, and shares it later. */
export const makeChannel = (name: string) => ask("room", { name });
export const shareChannel = (name: string) => ask("share", { name });
export const ban = (name: string, on: boolean) => ask("ban", { name, on: String(on) });

const box = (page: Page) => page.locator("form[aria-label=\"Compose message\"] input[type=text]");

/** The host takes things away from `guest` under their eyes and `member`'s, one
 *  of its own: each control stays, says why it is off, and is back with the
 *  permission. Both are in the host's voice room. */
export async function losesAndGetsBack(guest: Page, guestName: string, member: Page): Promise<void> {
  const w = WORLD!;
  const soon = { timeout: 10_000 };
  const off = async (button: Locator, why: string) => {
    await expect(button).toBeDisabled(soon);
    await expect(button).toHaveAttribute("title", why);
  };

  await guest.getByRole("button", { name: "Turn on camera" }).click();
  const tile = member.locator(".voice-tile", { hasText: guestName });
  await expect(tile.locator(".cam-badge")).toBeVisible({ timeout: 30_000 });
  await shareScreen(guest);
  await expect(member.locator(".live-chip")).toHaveCount(1, { timeout: 30_000 });
  await opensCameraFromStrip(member, guestName);
  await permit(w.voice.id, "voice.camera", false);
  await permit(w.voice.id, "voice.screen_share", false);
  await off(guest.locator(".voice-media-bar .voice-dock-group.self button").nth(2), "You do not have permission to use the camera in this room");
  await off(guest.locator(".voice-media-bar .voice-dock-group.media button").first(), "You do not have permission to share your screen in this room");
  await expect(tile.locator(".cam-badge")).toHaveCount(0, soon);
  await expect(member.locator(".live-chip")).toHaveCount(0, soon);

  await permit(w.voice.id, "voice.join", false);
  await expect(guest.locator(".voice-status-room")).toHaveCount(0, soon);
  await expect(guest.getByText("removed from the voice", { exact: false }).first()).toBeVisible(soon);
  await off(guest.locator(".voice-room-join-btn"), "You do not have permission to join this room");
  await expect(tile).toHaveCount(0, soon);
  for (const p of ["voice.join", "voice.camera", "voice.screen_share"]) await permit(w.voice.id, p, true);
  await expect(guest.locator(".voice-room-join-btn")).toBeEnabled(soon);

  await openChannel(guest, w.text.name);
  await openChannel(member, w.text.name);
  await permit(w.text.id, "messages.send", false);
  await expect(box(guest)).toBeDisabled(soon);
  await expect(box(guest)).toHaveAttribute("placeholder", "You do not have permission to write here");
  await permit(w.text.id, "messages.send", true);
  await expect(box(guest)).toBeEnabled(soon);
}

/** Banned by the host, a guest sees the channel close and why; the ban over,
 *  they are back in it and in its list. */
export async function bannedAndLetBack(guest: Page, guestName: string, member: Page): Promise<void> {
  const w = WORLD!;
  const soon = { timeout: 10_000 };
  await openChannel(guest, w.text.name);
  await openChannel(member, w.text.name);
  await expect(person(member, guestName)).toBeVisible(soon);
  await ban(guestName, true);
  await expect(guest.getByText(`${w.host.name} has banned you from this channel`).first()).toBeVisible(soon);
  await expect(row(guest, w.text.name)).toBeDisabled();
  await expect(box(guest)).toHaveCount(0);
  await expect(guest.locator(".user-list-item")).toHaveCount(0);
  await expect(person(member, guestName)).toHaveCount(0, soon);
  await ban(guestName, false);
  await expect(row(guest, w.text.name)).toBeEnabled(soon);
  await openChannel(guest, w.text.name);
  await expect(person(member, guestName)).toBeVisible(soon);
  const back = uniqueName("back");
  await say(guest, back);
  await expect(message(member, back)).toHaveCount(1, soon);
}

/** `mod`, of the host, may give the floor; a guest asks for it and gets it.
 *  Neither is in the host's voice room before. `sound` makes the guest send
 *  something where silence is not transmitted. */
export async function asksForTheFloor(guest: Page, guestName: string, mod: Page, modName: string, sound?: () => Promise<void>): Promise<void> {
  const room = WORLD!.voice.name;
  const soon = { timeout: 10_000 };
  await ask("moderator", { name: modName });
  await ask("talk", { power: "50" });
  try {
    for (const p of [guest, mod]) await openChannel(p, room);
    await transmitContinuously(guest);
    await row(mod, room).dblclick();
    await expectInRoom(mod, room);
    await row(guest, room).dblclick();
    const warning = guest.locator(".confirm-modal");
    await expect(warning.or(guest.locator(".voice-status-room")).first()).toBeVisible({ timeout: 30_000 });
    if (await warning.isVisible()) await confirmInApp(guest);
    await expectInRoom(guest, room);
    const tile = mod.locator(".voice-tile", { hasText: guestName });
    await guest.getByRole("button", { name: "Raise hand" }).click();
    await tile.getByRole("button", { name: "Lower", exact: true }).click(soon);
    await guest.getByRole("button", { name: "Raise hand" }).click(soon);
    await expect(guest.getByRole("button", { name: "Lower hand" })).toBeVisible(soon);
    await tile.getByRole("button", { name: "Give the floor" }).click(soon);
    await expect(guest.getByRole("button", { name: /Raise hand|Lower hand/ })).toHaveCount(0, soon);
    await sound?.();
    await expectHears(mod);
  } finally {
    await ask("talk", { power: "0" });
  }
}

/** The crest `name` wears on their own hub, drawn wherever `viewer` meets them. */
export async function seesCrestOf(viewer: Page, name: string, text: string): Promise<void> {
  const drawn = (at: Locator) =>
    expect.poll(() => at.locator(".crest-mark img").first().evaluate((i: HTMLImageElement) => i.naturalWidth).catch(() => 0), { timeout: 15_000 }).toBeGreaterThan(0);
  await drawn(person(viewer, name));
  await drawn(message(viewer, text));
}

export const thirdLeaves = () => ask("leave", {});

export const row = (page: Page, name: string) => page.locator(".channel-item", { hasText: name });

/** Opens a channel, wherever the sidebar lists it. The row's left edge: its
 *  buttons are at the other end. */
export async function openChannel(page: Page, name: string): Promise<void> {
  await expect(row(page, name)).toBeVisible({ timeout: 30_000 });
  await row(page, name).click({ position: { x: 12, y: 8 } });
}

export const memberOn = (browser: Browser, hub: AlliedHub, name: string) =>
  newMemberPage(browser, name, { url: hub.url, inviteCode: hub.invite }, undefined, { homeHub: false });

export async function say(page: Page, text: string): Promise<void> {
  const box = page.locator("form[aria-label=\"Compose message\"] input[type=text]");
  await box.fill(text);
  await box.press("Enter");
}

export const message = (page: Page, text: string) => page.locator(".message", { hasText: text });

/** The open channel's member list, as one person sees it. */
export const person = (page: Page, name: string) => page.locator(".user-list-item", { hasText: name });

// Music turns the silence gate off, so a silent fake microphone still sends.
const MUSIC_PROFILE = JSON.stringify({
  profile: "music", customBitrate: null, customApp: "voip", customNoiseSuppress: true, customVad: false,
  vadThreshold: 0.02, customVadThreshold: 0.02, customChannels: 1, customComplexity: 9,
});
export const transmitContinuously = (page: Page) =>
  page.evaluate((cfg) => localStorage.setItem("wavvon.audio_profile", cfg), MUSIC_PROFILE);

export async function expectInRoom(page: Page, room: string): Promise<void> {
  await expect(page.locator(".voice-status-room").first()).toHaveText(room, { timeout: 60_000 });
}

/** Voice packets arrived, were opened with a key and decoded: the inbound loss
 *  stays "—" until then. */
export async function expectHears(page: Page): Promise<void> {
  await page.bringToFront();
  await page.locator(".conn-chip").click({ timeout: 15_000 });
  await expect(page.locator(".conn-panel .conn-row").filter({ hasText: "Packet loss (in)" }).locator(".conn-val"))
    .toHaveText(/^\d+(\.\d+)? %$/, { timeout: 90_000 });
  await page.keyboard.press("Escape");
}

/** Width of a decoded frame: 0 until one arrives. */
export const frameWidth = (page: Page, selector: string) =>
  page.evaluate((s) => document.querySelector<HTMLVideoElement>(s)?.videoWidth ?? 0, selector);

/** A camera is announced to everyone and opens on a click, never by itself. */
export async function openCameraOf(viewer: Page, name: string): Promise<void> {
  const tile = viewer.locator(".voice-tile", { hasText: name });
  await expect(tile.locator(".cam-badge")).toBeVisible({ timeout: 30_000 });
  await tile.locator(".voice-tile-open-camera").click();
  await showsCamera(tile);
}

const showsCamera = (tile: Locator) =>
  expect
    .poll(() => tile.locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth).catch(() => 0), { timeout: 60_000 })
    .toBeGreaterThan(0);

/** Beside a share the faces are small: the camera still opens from one, and its
 *  button stays inside it. */
async function opensCameraFromStrip(viewer: Page, name: string): Promise<void> {
  await watchShare(viewer);
  const face = viewer.locator(".voice-tiles.size-strip .voice-tile", { hasText: name });
  const button = face.locator(".voice-tile-open-camera");
  await expect(button).toBeVisible();
  const [f, b] = [await face.boundingBox(), await button.boundingBox()];
  expect(b!.width).toBeLessThanOrEqual(f!.width);
  expect(b!.height).toBeLessThanOrEqual(f!.height);
  await button.click();
  await showsCamera(face);
}

/** `owner`, in the room, turns the camera on and off under `viewer`'s eyes, who
 *  has the room open without being in it. */
export async function seesCameraFromOutside(viewer: Page, owner: Page, name: string): Promise<void> {
  const tile = viewer.locator(".voice-tile", { hasText: name });
  await owner.getByRole("button", { name: "Turn on camera" }).click();
  await expect(tile.locator(".cam-badge")).toBeVisible({ timeout: 10_000 });
  await expect(tile.locator(".voice-tile-open-camera")).toBeDisabled();
  await expect(tile.locator(".voice-tile-open-camera")).toHaveAttribute("title", "Join the room to open it");
  await owner.getByRole("button", { name: "Turn off camera" }).click();
  await expect(tile.locator(".cam-badge")).toHaveCount(0, { timeout: 10_000 });
}

export async function shareScreen(page: Page, withTheHub = false): Promise<void> {
  await page.getByRole("button", { name: "Share screen" }).click();
  if (withTheHub) await page.getByRole("dialog").getByText("Anyone in the hub", { exact: false }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Share", exact: true }).click({ timeout: 30_000 });
}

export async function watchShare(viewer: Page): Promise<void> {
  await viewer.locator(".live-chip").first().click({ timeout: 30_000 });
  await expect
    .poll(() => frameWidth(viewer, ".screen-share-panel video.main-stream"), { timeout: 60_000 })
    .toBeGreaterThan(0);
}

/** The host is down under `viewer`, who has its text channel open: nothing can
 *  be written, and `hostMember` is not shown as online. */
export async function closedWhileDown(viewer: Page, hostMember: string): Promise<void> {
  await expect(box(viewer)).toBeDisabled();
  await expect(box(viewer)).toHaveAttribute("placeholder", `${WORLD!.host.name} is not answering right now`);
  await expect(viewer.locator(".user-list-item.offline", { hasText: hostMember })).toBeVisible({ timeout: 10_000 });
}

export const listedIn = (page: Page, room: string, name: string) =>
  page.locator(".channel-item-wrap", { has: row(page, room) }).getByText(name);

/** `who` goes back and forth between the host's room and `own`, one of their
 *  own hub: the bar follows and nobody, `others` included, sees them in the
 *  room they left. */
export async function switchesRooms(who: Page, name: string, own: string, others: Page, firstVisit: boolean): Promise<void> {
  const allied = WORLD!.voice.name;
  await row(who, allied).dblclick();
  // Asked once per allied hub: it will see the address.
  if (firstVisit) await confirmInApp(who);
  await expectInRoom(who, allied);
  await expect(listedIn(who, allied, name)).toHaveCount(1);
  for (let i = 0; i < 2; i++) {
    for (const [to, from] of [[own, allied], [allied, own]]) {
      await row(who, to).dblclick();
      await expectInRoom(who, to);
      await expect(listedIn(who, to, name)).toHaveCount(1);
      await expect(listedIn(who, from, name)).toHaveCount(0, { timeout: 5_000 });
      // A roster read late would bring them back.
      await who.waitForTimeout(2_000);
      await expect(listedIn(who, from, name)).toHaveCount(0);
      await expect(listedIn(others, allied, name)).toHaveCount(to === allied ? 1 : 0);
    }
  }
}

/** In the host's voice room, `who` turns invisible and visible again under
 *  the eyes of `others`. */
export async function vanishesFromRoom(who: Page, name: string, others: Page[]): Promise<void> {
  const allied = WORLD!.voice.name;
  const status = async (from: string, to: string) => {
    await who.locator(".user-menu-trigger:visible").click();
    await who.getByRole("menu").getByRole("menuitem", { name: new RegExp(`^${from}`) }).click();
    await who.getByRole("menu").getByRole("menuitemradio", { name: new RegExp(`^${to}`) }).click();
  };
  await status("Online", "Invisible");
  for (const p of others) await expect(listedIn(p, allied, name)).toHaveCount(0, { timeout: 10_000 });
  // To themselves they are still there, as in a room of their own hub.
  await expect(listedIn(who, allied, name)).toHaveCount(1);
  await expect(who.locator(".voice-tile", { hasText: name })).toHaveCount(1);
  await status("Invisible", "Online");
  for (const p of others) await expect(listedIn(p, allied, name)).toHaveCount(1, { timeout: 10_000 });
}

/** Out of the host's room, nothing says "in voice" any more. */
export async function leavesRoom(who: Page): Promise<void> {
  await expect(who.locator(".hub-tab-voice").first()).toBeVisible();
  await who.getByRole("button", { name: "Leave voice" }).first().click();
  await expect(who.locator(".voice-status-room")).toHaveCount(0);
  await expect(who.locator(".hub-tab-voice")).toHaveCount(0);
}

/** A reply in the host's forum lights its row for `guest`, who may read it and,
 *  without the permission, is told so instead of being let to write. */
export async function forumNewsAndReadOnly(guest: Page, member: Page): Promise<void> {
  const w = WORLD!;
  const reply = (p: Page) => p.locator(".forum-reply-composer textarea");
  const dot = row(guest, w.forum.name).locator(".channel-unread-dot");
  await openChannel(guest, w.forum.name);
  await openChannel(guest, w.text.name);
  await expect(dot).toHaveCount(0);
  await openChannel(member, w.forum.name);
  await member.getByText(w.post).first().click();
  await reply(member).fill(uniqueName("news"));
  await member.locator(".forum-reply-send").click();
  await expect(dot).toBeVisible({ timeout: 10_000 });
  await openChannel(guest, w.forum.name);
  await expect(dot).toHaveCount(0);
  await guest.getByText(w.post).first().click();
  await expect(reply(guest)).toBeEnabled();
  await permit(w.forum.id, "messages.send", false);
  try {
    await expect(reply(guest)).toBeDisabled({ timeout: 10_000 });
    await expect(reply(guest)).toHaveAttribute("placeholder", "You do not have permission to write here");
  } finally {
    await permit(w.forum.id, "messages.send", true);
  }
  await expect(reply(guest)).toBeEnabled({ timeout: 10_000 });
}
