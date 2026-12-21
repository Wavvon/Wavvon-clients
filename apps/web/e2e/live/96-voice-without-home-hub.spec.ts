import { test, expect, type Page } from "@playwright/test";
import { HUB_URL, channelButton, createChannel, expectInHub, newMemberPage, uniqueName } from "./helpers/live";

// P96 — voice needs no home hub (Wavvon-clients#1030).
//
// A home hub routes DMs, notifications and recovery; a user goes anywhere
// without one. The SDKs once made a voice join publish the device record on
// the home hubs first, so an identity that had not chosen one could not enter
// any voice room, and every other voice spec picked a home hub for its member,
// which hid it. Here the member never chooses one, and the claim is decrypted
// audio in both directions: the inbound packet-loss readout is "—" until
// frames from a sender were unsealed with the key wrapped to the device it
// joined with (see 62-voice-datagram for what that readout proves).

const MUSIC_PROFILE = JSON.stringify({
  profile: "music",
  customBitrate: null,
  customApp: "voip",
  customNoiseSuppress: true,
  customVad: false,
  vadThreshold: 0.02,
  customVadThreshold: 0.02,
  customChannels: 1,
  customComplexity: 9,
});

async function transmitContinuously(page: Page) {
  await page.evaluate((cfg) => localStorage.setItem("wavvon.audio_profile", cfg), MUSIC_PROFILE);
}

async function joinVoice(page: Page, channel: string) {
  await channelButton(page, channel).dblclick();
  await expect(page.locator(".voice-status-room").first()).toHaveText(channel, { timeout: 30000 });
}

async function inboundDecrypts(page: Page) {
  await page.bringToFront();
  if (!(await page.locator(".conn-panel").isVisible())) await page.locator(".conn-chip").click();
  await expect(page.locator(".conn-panel")).toBeVisible();
  const loss = page.locator(".conn-panel .conn-row").filter({ hasText: "Packet loss (in)" }).locator(".conn-val");
  await expect(loss).toHaveText(/^\d+(\.\d+)? %$/, { timeout: 60000 });
}

test("a member with no home hub joins voice and both sides decrypt", async ({ page, browser }) => {
  const info = await (await page.request.get(`${HUB_URL}/info`)).json();
  test.skip(!info.capabilities?.includes("voice.webrtc"), "hub does not advertise voice.webrtc");
  test.setTimeout(150000);

  await page.goto("/");
  await expectInHub(page);
  await transmitContinuously(page);
  const channel = uniqueName("nohome");
  await createChannel(page, channel, "Voice channel");
  await joinVoice(page, channel);

  const { context, page: member } = await newMemberPage(browser, uniqueName("Roamer"), undefined, undefined, { homeHub: false });
  try {
    await transmitContinuously(member);
    await joinVoice(member, channel);

    await inboundDecrypts(page);
    await inboundDecrypts(member);
  } finally {
    await context.close();
  }
});
