import { expect, type Browser, type Page } from "@playwright/test";
import { newMemberPage } from "./live";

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
  post: string;
  reply: string;
  /** Stops and starts the host hub. */
  control: string;
}

export const WORLD: AllianceWorld | null = process.env.WAVVON_E2E_ALLIANCE
  ? (JSON.parse(process.env.WAVVON_E2E_ALLIANCE) as AllianceWorld)
  : null;
export const NO_ALLIANCE = "no alliance set up: run e2e-topology's alliancebrowser stage";

export const hostHub = (what: "stop" | "start") => fetch(`${WORLD!.control}/${what}`);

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
  await expect
    .poll(() => tile.locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth).catch(() => 0), { timeout: 60_000 })
    .toBeGreaterThan(0);
}

export async function shareScreen(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Share screen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Share", exact: true }).click({ timeout: 30_000 });
}

export async function watchShare(viewer: Page): Promise<void> {
  await viewer.locator(".live-chip").first().click({ timeout: 30_000 });
  await expect
    .poll(() => frameWidth(viewer, ".screen-share-panel video.main-stream"), { timeout: 60_000 })
    .toBeGreaterThan(0);
}
