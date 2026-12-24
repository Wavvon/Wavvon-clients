import { test, expect } from "@playwright/test";
import { expectInHub, hubApi, identityIdOfSeed, newMemberPage, randomSeedHex, uniqueName } from "./helpers/live";

// P61 — the branch where a DM would leave this device readable.
//
// It cannot be provoked against a healthy hub: every client with a home hub
// publishes its device key there, so a real recipient always has one. The route interception
// is the point rather than a shortcut — what is under test is the client's
// answer to what the hub says, and this is the only way to make the hub say
// it. Before 2026-09-07 the answer was to post the message in the clear and
// mention it to nobody, and a *failed* lookup got the same treatment as an
// absent key.

async function startDmWith(page: Parameters<typeof expectInHub>[0], memberName: string) {
  const memberRow = page.locator("li.user-list-item", { hasText: memberName });
  await expect(memberRow).toBeVisible({ timeout: 10000 });
  await memberRow.click({ button: "right" });
  await page.locator(".context-menu").getByText("Direct message").click();
  const composer = page.getByPlaceholder("Write a message");
  await expect(composer).toBeVisible({ timeout: 10000 });
  return composer;
}

test("a recipient with no published key gets asked about, not sent to", async ({ page, browser }) => {
  test.setTimeout(90000);
  await page.goto("/");
  await expectInHub(page);

  const memberName = uniqueName("Keyless");
  const seed = randomSeedHex();
  const { context, page: member } = await newMemberPage(browser, memberName, undefined, seed);
  const memberDevices = `**/identity/${identityIdOfSeed(seed)}/device-keys*`;
  try {
    await hubApi(page, "/channels", { method: "POST", body: { name: uniqueName("consent") } });

    // The hub reports this identity as having no device key at all.
    await page.route(memberDevices, (route) =>
      route.request().method() === "GET" ? route.fulfill({ status: 404, body: "no device keys" }) : route.fallback(),
    );

    await page.reload();
    await expectInHub(page);
    const composer = await startDmWith(page, memberName);

    const text = `should-not-leave ${Date.now()}`;
    await composer.fill(text);
    await composer.press("Enter");

    // Asked, not sent.
    const dialog = page.getByRole("dialog", { name: "Not encrypted" });
    await expect(dialog).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(text).first()).not.toBeVisible();

    // Declining leaves the message where it was typed — losing it would be
    // its own bug, and the reason the composer clears last.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).not.toBeVisible();
    await expect(composer).toHaveValue(text);

    // Consenting sends it.
    await composer.press("Enter");
    await expect(dialog).toBeVisible({ timeout: 10000 });
    await dialog.getByRole("button", { name: "Send anyway" }).click();
    await expect(page.getByText(text).first()).toBeVisible({ timeout: 10000 });
  } finally {
    await context.close();
  }
});

test("a home hub that does not answer is said in plain words, and the send shows meanwhile", async ({ page, browser }) => {
  test.setTimeout(90000);
  await page.goto("/");
  await expectInHub(page);
  const memberName = uniqueName("Unreachable");
  const seed = randomSeedHex();
  const { context } = await newMemberPage(browser, memberName, undefined, seed);
  try {
    await hubApi(page, "/channels", { method: "POST", body: { name: uniqueName("consent") } });
    // What the hub answers after its own wait for the other home hubs.
    await page.route(`**/identity/${identityIdOfSeed(seed)}/device-keys*`, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      await new Promise((r) => setTimeout(r, 2500));
      await route.fulfill({ status: 502, body: "No home hub of that master could be reached" });
    });
    await page.reload();
    await expectInHub(page);
    const composer = await startDmWith(page, memberName);
    await composer.fill("are you there");
    await composer.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "Sending…" })).toBeVisible();
    await expect(page.getByText("None of this person's home hubs is answering right now").first()).toBeVisible({ timeout: 40000 });
    await expect(page.getByText("Sending…")).toHaveCount(0);
    await expect(composer).toHaveValue("are you there");
  } finally {
    await context.close();
  }
});

test("a key lookup that fails is not read as a missing key", async ({ page, browser }) => {
  test.setTimeout(90000);
  await page.goto("/");
  await expectInHub(page);

  const memberName = uniqueName("Ratelimited");
  const seed = randomSeedHex();
  const { context, page: member } = await newMemberPage(browser, memberName, undefined, seed);
  const memberDevices = `**/identity/${identityIdOfSeed(seed)}/device-keys*`;
  try {
    await hubApi(page, "/channels", { method: "POST", body: { name: uniqueName("consent") } });

    // The shared per-IP auth limiter answers this way under load, and so does
    // a hub halfway through a restart.
    await page.route(memberDevices, (route) =>
      route.request().method() === "GET" ? route.fulfill({ status: 429, body: "Rate limit exceeded" }) : route.fallback(),
    );

    await page.reload();
    await expectInHub(page);
    const composer = await startDmWith(page, memberName);

    const text = `must-not-leak ${Date.now()}`;
    await composer.fill(text);
    await composer.press("Enter");

    // No prompt: there is no decision to put to the user, because nothing is
    // known about this recipient's key. And nothing sent, in any form.
    await expect(page.getByRole("dialog", { name: "Not encrypted" })).not.toBeVisible();
    await expect(page.getByText(text).first()).not.toBeVisible();
    await expect(composer).toHaveValue(text);
  } finally {
    await context.close();
  }
});
