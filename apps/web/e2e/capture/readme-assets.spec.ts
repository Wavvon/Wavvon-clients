import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { IDENTITY_KEYS_FORMAT, IdentityKeys, publishHomeHubs, type ControlRecord, type IdentityKeyFile, type SubkeyCert } from "@wavvon/sdk";
import { identityRow, IDENTITY_DB_VERSION } from "../helpers/identity";

// Captures the README marketing assets (screenshots, join-flow video and the
// animated tour) against a demo-seeded hub. Not part of the regular suites — run it
// explicitly with the dedicated config after seeding a fresh hub:
//
//   # 1. fresh hub on :3100 (own working dir + own Postgres DB), then:
//   #    UPDATE hub_settings SET value='false' WHERE key='invite_only';
//   # 2. HUB_URL=http://localhost:3100 CREDS_OUT=<creds.json> demo-seed
//   # 3. a second hub (own dir, own DB, port 3200) seeded the same way, then
//   #    given its own look so the tab switch reads: PATCH /hub (name "Pixel
//   #    Garden", description, icon), renamed channels, and fresh messages
//   #    in a "garden-chat" channel. A hub switch opens the first non-category
//   #    channel in list order, so POST /channels/reorder puts garden-chat
//   #    first there and #general first on the first hub. Kick the second
//   #    hub's seeded "patches": the viewer joins it as a different key.
//   #    CAPTURE_CREDS2=<second hub creds> keeps a few of its members online.
//   #    Run the screenshots test before the tour: the tour's live messages
//   #    stay in #general.
//   # 4. a vite on a free port: WAVVON_E2E_APP_URL=http://localhost:<port>
//   # 5. an event in #general: POST /events as the admin
//   # 6. from apps/web:
//   CAPTURE_CREDS=<creds.json> CAPTURE_OUT=<assets-dir> \
//     npx playwright test --config e2e/capture/playwright.capture.config.ts
//
// Screenshots land as screenshot-channel.png / screenshot-dev-talk.png /
// screenshot-game-night.png / screenshot-voice.png (1600x1000 @2x =
// 3200x2000), plus
// join-flow.webm to convert to GIF with ffmpeg.
//
// The tour test (-g tour) writes tour-raw.webm plus tour-trim.json: the video
// starts when the page is created, so the sign-in and hub setup are cut off at
// trimStart (ffmpeg -ss). Speed the slow stretches up and encode with a
// two-pass palette GIF at 960 px.

const APP_URL = process.env.WAVVON_E2E_APP_URL ?? "http://localhost:1421";
const HUB_URL = process.env.CAPTURE_HUB_URL ?? "http://localhost:3100";
const CREDS_PATH = process.env.CAPTURE_CREDS ?? "";
const OUT_DIR = process.env.CAPTURE_OUT ?? "";
const HUB2_URL = process.env.CAPTURE_HUB2_URL ?? "http://localhost:3200";
const CREDS2_PATH = process.env.CAPTURE_CREDS2 ?? "";

// What demo-seed writes per identity (Wavvon-server crates/demo-seed): the
// identity id, its master device's controller and device keys, the device's
// name, the control chain and the device's cert.
interface DemoIdentity {
  display_name: string;
  public_key: string;
  controller_secret_hex: string;
  device_secret_hex: string;
  device_label: string;
  control_chain: ControlRecord[];
  subkey_cert: SubkeyCert;
  session_token: string;
}
interface DemoCreds {
  hub_url: string;
  admin: DemoIdentity;
  members: DemoIdentity[];
}

function loadCreds(): DemoCreds {
  return JSON.parse(fs.readFileSync(CREDS_PATH, "utf8")) as DemoCreds;
}

function identityByName(creds: DemoCreds, name: string): DemoIdentity {
  const all = [creds.admin, ...creds.members];
  const found = all.find((i) => i.display_name === name);
  if (!found) throw new Error(`No demo identity named ${name}; have: ${all.map((i) => i.display_name).join(", ")}`);
  return found;
}

/** The key file of the demo identity's master device, checked as the app checks it. */
async function keysOf(identity: DemoIdentity): Promise<IdentityKeys> {
  const file: IdentityKeyFile = {
    format: IDENTITY_KEYS_FORMAT,
    v: 1,
    identity_id: identity.public_key,
    device_label: identity.device_label,
    subkey_seed_hex: identity.device_secret_hex,
    cert: identity.subkey_cert,
    control: identity.control_chain,
    controller_seed_hex: identity.controller_secret_hex,
  };
  return IdentityKeys.load(file);
}

// Puts the demo identity on this browser (no UI signs in with someone else's
// keys, so the row goes straight into the app's store), then joins the demo
// hub. The demo hub already knows each identity's display name. demo-seed
// picks no home hub, and without one the screenshots would show the
// "choose a home hub" notices in DMs and settings, so the hub is made the
// identity's home hub first, signed with the controller key the credentials
// carry.
async function onboard(page: Page, identity: DemoIdentity, hubUrl = HUB_URL): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: /^Create a/ }).waitFor({ timeout: 20000 });
  const keys = await keysOf(identity);
  const published = await publishHomeHubs(keys, [hubUrl]);
  if (!published.accepted.length) throw new Error(`${hubUrl} refused ${identity.display_name}'s home hub list`);
  const row = identityRow(keys.toJSON(), identity.display_name, 0);
  await page.evaluate(async ({ row, version }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("wavvon", version);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("identity", "readwrite");
      tx.objectStore("identity").put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    localStorage.setItem("wavvon:active_account_id", row.id);
  }, { row, version: IDENTITY_DB_VERSION });
  await page.reload();
  await page.getByPlaceholder(/hub\.example\.com/).fill(hubUrl);
  await page.getByRole("button", { name: "Join hub" }).click();
  await expect(page.getByRole("button", { name: "Join hub" })).toBeHidden({ timeout: 20000 });
  await expect(page.locator(".hub-header-name")).not.toHaveText("Hub", { timeout: 15000 });
}

async function newIdentityContext(
  browser: Browser,
  identity: DemoIdentity,
  viewport = { width: 1280, height: 800 },
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL: APP_URL,
    // browser.newContext() does not inherit the config's `use`, so the
    // locale has to be repeated here or the English selectors miss.
    locale: "en-US",
    storageState: { cookies: [], origins: [] },
    viewport,
  });
  const page = await context.newPage();
  await onboard(page, identity);
  return { context, page };
}

function channelButton(page: Page, name: string) {
  return page.getByRole("button", { name: new RegExp(`^${name}(,| )|^${name}$`) }).first();
}

test.skip(!CREDS_PATH || !OUT_DIR, "set CAPTURE_CREDS and CAPTURE_OUT to run the capture");

test("capture README screenshots", async ({ browser }) => {
  test.setTimeout(600000);
  const creds = loadCreds();

  // Four members sit in Lounge voice so the sidebar shows a live roster.
  const voiceNames = ["MidnightOwl", "Stonebeard", "Nova", "ferris_the_crab"];
  const voiceContexts: BrowserContext[] = [];
  for (const name of voiceNames) {
    const { context, page } = await newIdentityContext(browser, identityByName(creds, name));
    voiceContexts.push(context);
    // Double-clicking a channel row in the sidebar joins its voice session.
    await channelButton(page, "Lounge").dblclick();
    await expect(page.locator(".hub-tab-voice")).toBeVisible({ timeout: 20000 });
  }

  // The viewer identity the screenshots are taken as.
  const { context, page } = await newIdentityContext(
    browser,
    identityByName(creds, "patches"),
    { width: 1600, height: 1000 },
  );

  for (const [channel, file] of [
    ["general", "screenshot-channel.png"],
    ["dev-talk", "screenshot-dev-talk.png"],
    ["game-night", "screenshot-game-night.png"],
  ] as const) {
    await channelButton(page, channel).click();
    // Let messages, reactions, presence, and the voice roster settle.
    await expect(page.locator(".message").first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(OUT_DIR, file) });
  }

  // The voice room with the viewer joined, so the speaking rings show.
  await channelButton(page, "Lounge").click();
  await expect(page.locator(".voice-room")).toBeVisible({ timeout: 15000 });
  await page.getByRole("button", { name: "Join voice" }).click();
  await expect(page.locator(".hub-tab-voice")).toBeVisible({ timeout: 20000 });
  await page.mouse.move(0, 0);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(OUT_DIR, "screenshot-voice.png") });

  await context.close();
  for (const c of voiceContexts) await c.close();
});

test("capture join-flow video", async ({ browser }) => {
  test.setTimeout(300000);
  const context = await browser.newContext({
    baseURL: APP_URL,
    // browser.newContext() does not inherit the config's `use`, so the
    // locale has to be repeated here or the English selectors miss.
    locale: "en-US",
    storageState: { cookies: [], origins: [] },
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: OUT_DIR, size: { width: 1280, height: 800 } },
  });
  const page = await context.newPage();

  // The flow the GIF shows: create an identity (keys only, no phrase), name
  // the account, pick a display name, join the hub by URL, land in the
  // community.
  await page.goto("/");
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /^Create an identity/ }).click();
  await expect(page.getByRole("heading", { name: "Name this account" })).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1200); // linger on the suggested account name
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Set up your profile" })).toBeVisible({ timeout: 15000 });
  await page.getByPlaceholder("Display name").pressSequentially("kestrel", { delay: 120 });
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForTimeout(1000);
  await page.getByPlaceholder(/hub\.example\.com/).fill(HUB_URL);
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Join hub" }).click();
  await expect(page.getByRole("button", { name: "Join hub" })).toBeHidden({ timeout: 20000 });
  await channelButton(page, "general").click();
  await expect(page.locator(".message").first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(2500);

  const video = page.video();
  await context.close();
  if (video) {
    const raw = await video.path();
    fs.renameSync(raw, path.join(OUT_DIR, "join-flow.webm"));
  }
});


async function hubApi(identity: DemoIdentity, method: string, route: string, body?: unknown): Promise<unknown> {
  const res = await fetch(`${HUB_URL}${route}`, {
    method,
    headers: { Authorization: `Bearer ${identity.session_token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${route} -> ${res.status}`);
  return res.json().catch(() => null);
}

// Headless video has no pointer, so a dot follows every mouse move.
const CURSOR_DOT = `
  const dot = document.createElement("div");
  dot.style.cssText = "position:fixed;left:-40px;top:-40px;width:22px;height:22px;margin:-11px 0 0 -11px;" +
    "border-radius:50%;background:rgba(255,255,255,.85);border:2px solid #111;box-shadow:0 0 0 3px rgba(255,255,255,.35);" +
    "pointer-events:none;z-index:2147483647;transition:transform .08s";
  const mount = () => document.documentElement.appendChild(dot);
  document.documentElement ? mount() : document.addEventListener("DOMContentLoaded", mount);
  window.addEventListener("mousemove", (e) => { dot.style.left = e.clientX + "px"; dot.style.top = e.clientY + "px"; }, true);
  window.addEventListener("mousedown", () => { dot.style.transform = "scale(.7)"; }, true);
  window.addEventListener("mouseup", () => { dot.style.transform = "scale(1)"; }, true);
`;

test("capture README tour video", async ({ browser }) => {
  test.setTimeout(600000);
  const creds = loadCreds();
  const patches = identityByName(creds, "patches");

  const voiceContexts: BrowserContext[] = [];
  for (const name of ["MidnightOwl", "Stonebeard", "ferris_the_crab"]) {
    const { context, page } = await newIdentityContext(browser, identityByName(creds, name));
    voiceContexts.push(context);
    await channelButton(page, "Lounge").dblclick();
    await expect(page.locator(".hub-tab-voice")).toBeVisible({ timeout: 20000 });
  }

  // A few members of the second hub stay signed in there so its member list
  // shows people online.
  if (CREDS2_PATH) {
    const creds2 = JSON.parse(fs.readFileSync(CREDS2_PATH, "utf8")) as DemoCreds;
    for (const name of ["Nova", "kira.dev", "MidnightOwl"]) {
      const context2 = await browser.newContext({ baseURL: APP_URL, locale: "en-US", storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 800 } });
      voiceContexts.push(context2);
      await onboard(await context2.newPage(), identityByName(creds2, name), HUB2_URL);
    }
  }

  const context = await browser.newContext({
    baseURL: APP_URL,
    locale: "en-US",
    storageState: { cookies: [], origins: [] },
    viewport: { width: 1600, height: 1000 },
    recordVideo: { dir: OUT_DIR, size: { width: 1600, height: 1000 } },
  });
  await context.addInitScript(CURSOR_DOT);
  const page = await context.newPage();
  const recordingStart = Date.now();

  // Setup the viewer never shows: sign in, join a second hub, pin both so
  // they are top-bar tabs. The video is trimmed to start after this.
  await onboard(page, patches);
  await page.getByRole("button", { name: /^Hubs/ }).click();
  await page.getByRole("button", { name: /Join a hub/ }).click();
  await page.getByPlaceholder(/hub\.example\.com/).fill(HUB2_URL);
  await page.getByRole("button", { name: "Join hub" }).click();
  await expect(page.locator(".hub-header-name")).toHaveText("Pixel Garden", { timeout: 20000 });
  await page.getByRole("button", { name: /^Hubs/ }).click();
  for (const name of ["Wavvon HQ", "Pixel Garden"]) {
    await page.locator(`.hub-drawer-pin[aria-label="Pin ${name}"]`).click();
    await expect(page.locator(`.hub-drawer-pin[aria-label="Unpin ${name}"]`)).toBeVisible();
  }
  await page.keyboard.press("Escape");
  const hub1Tab = page.locator('.hub-tab[title^="Wavvon HQ"]');
  const hub2Tab = page.locator('.hub-tab[title^="Pixel Garden"]');
  await hub1Tab.click();
  await expect(page.locator(".hub-header-name")).toHaveText("Wavvon HQ");
  // Open #general and let its messages render before the trim point, so the
  // video never opens on the empty "Welcome to #general" state.
  await channelButton(page, "general").click();
  await expect(page.locator(".message").first()).toBeVisible({ timeout: 15000 });
  await page.mouse.move(800, 500);
  await page.waitForTimeout(800);

  let pointer = { x: 800, y: 500 };
  const glide = async (target: ReturnType<Page["locator"]>) => {
    const box = await target.boundingBox();
    if (!box) throw new Error("glide target is not visible");
    pointer = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(pointer.x, pointer.y, { steps: 12 });
    await page.waitForTimeout(150);
  };
  // Clicks at the glided-to point rather than re-resolving the locator, which
  // can re-render under a hovering pointer (hub tabs expand on hover).
  const press = async (target: ReturnType<Page["locator"]>, double = false) => {
    await glide(target);
    if (double) await page.mouse.dblclick(pointer.x, pointer.y);
    else await page.mouse.click(pointer.x, pointer.y);
  };

  const trimStart = (Date.now() - recordingStart) / 1000;

  // 1. Chat: other members write, one reacts, the viewer RSVPs.
  await page.waitForTimeout(500);
  const general = (await hubApi(patches, "GET", "/channels") as Array<{ id: string; name: string }>).find((c) => c.name === "general")!;
  const say = (who: string, content: string) =>
    hubApi(identityByName(creds, who), "POST", `/channels/${general.id}/messages`, { content }) as Promise<{ id: string }>;
  await say("kira.dev", "Heads up: hub 0.11 sends screen share over WebRTC too, no config needed.");
  await page.waitForTimeout(600);
  const last = await say("Vex", "Nice, just tested it on my phone and it is crystal clear.");
  await page.waitForTimeout(500);
  await hubApi(identityByName(creds, "Stonebeard"), "POST", `/channels/${general.id}/messages/${last.id}/reactions`, { emoji: "\u{1F389}" });
  await page.waitForTimeout(500);
  await press(page.getByRole("button", { name: "Events" }).or(page.locator("button[aria-label*='vents']")).first());
  await page.waitForTimeout(450);
  await press(page.getByRole("button", { name: "Going", exact: true }));
  await page.waitForTimeout(500);
  await press(page.getByRole("button", { name: "Close" }).last());
  await page.waitForTimeout(150);

  // 2. Voice: join the room the other three members are already in.
  await press(channelButton(page, "Lounge"), true);
  await expect(page.locator(".hub-tab-voice")).toBeVisible({ timeout: 20000 });
  await page.mouse.move(800, 600, { steps: 10 });
  await page.waitForTimeout(1900);

  // 3. Hubs: over to the other hub. While the viewer is there, two members of
  // the first hub mention them, and its tab lights up with a red count.
  await press(hub2Tab);
  await expect(page.locator(".hub-header-name")).toHaveText("Pixel Garden");
  await expect(page.locator(".message").first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1200);
  await say("Nova", "@patches the game night poll is up, which day works for you?");
  await page.waitForTimeout(700);
  await say("kira.dev", "@patches your screen share fix is in 0.11, thanks!");
  await expect(hub1Tab.locator(".hub-unread-pill.mention")).toHaveText("2", { timeout: 15000 });
  // The pointer stays clear of the tab: hovering it would cover the count.
  await page.mouse.move(800, 500, { steps: 10 });
  await page.waitForTimeout(1300);

  // 4. Activity: every hub's mentions in one list; a click lands on the message.
  await press(page.locator(".top-bar-activity"));
  await expect(page.locator(".activity-item").first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1800);
  await press(page.locator(".activity-item").first());
  await expect(page.locator(".hub-header-name")).toHaveText("Wavvon HQ");
  await page.waitForTimeout(1600);

  await press(channelButton(page, "general"));
  // 5. Theme: new theme from Dark, retint the accent, the whole app follows.
  await press(page.locator(".top-bar").getByRole("button").last());
  await page.waitForTimeout(150);
  await press(page.getByText("Appearance", { exact: true }).first());
  await page.waitForTimeout(200);
  await press(page.getByRole("button", { name: /New theme/ }));
  await page.waitForTimeout(200);
  await press(page.getByRole("button", { name: "Open the editor" }));
  await page.waitForTimeout(300);
  await press(page.locator(".te-stage-wrap").getByRole("button", { name: "Going", exact: true }));
  await page.waitForTimeout(200);
  await press(page.locator(".te-popover, [role=dialog]").getByText("Accent", { exact: true }).first());
  await page.waitForTimeout(200);
  const hue = page.locator(".te-hue");
  const hb = (await hue.boundingBox())!;
  await page.mouse.move(hb.x + hb.width * 0.13, hb.y + hb.height / 2, { steps: 12 });
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width * 0.72, hb.y + hb.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  await press(page.getByRole("button", { name: "Save and use" }));
  await page.waitForTimeout(300);
  await press(page.getByRole("button", { name: "Close" }).last());
  await page.waitForTimeout(1000);

  const video = page.video();
  await context.close();
  for (const c of voiceContexts) await c.close();
  if (video) {
    fs.renameSync(await video.path(), path.join(OUT_DIR, "tour-raw.webm"));
    fs.writeFileSync(path.join(OUT_DIR, "tour-trim.json"), JSON.stringify({ trimStart }));
  }
});
