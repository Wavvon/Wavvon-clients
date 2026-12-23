import { test, expect, type Page } from "@playwright/test";
import { chooseHomeHub, dismissHubSetupWizard, expectInHub, HUB_URL, newMemberPage, uniqueName } from "./helpers/live";

// P97 — entering a hub says how to reach the person (#1108): every hub they
// are on holds their signed home hub list, whether they chose the home hub
// before entering it or after.
//
// Needs the second hub P77 uses; skipped without it.

const SECOND = process.env.WAVVON_E2E_SECOND_HUB_URL;

const accountId = (page: Page) => page.evaluate(() => localStorage.getItem("wavvon:active_account_id")!);

/** The home hubs `hub` answers for the person, or null when it holds no list. */
async function homeHubsOn(hub: string, id: string): Promise<string[] | null> {
  const res = await fetch(`${hub}/identity/${id}/designation`);
  if (res.status === 404) return null;
  expect(res.status).toBe(200);
  return ((await res.json()) as { hubs: string[] }).hubs;
}

async function joinSecond(page: Page, input: string) {
  const tab = page.locator(`.hub-tab[title*="${new URL(SECOND!).host}"]`).first();
  if (!(await tab.isVisible().catch(() => false))) {
    await page.locator(".top-bar-hubs:visible").click();
    await page.getByRole("dialog", { name: "Your hubs" }).getByRole("button", { name: "Join a hub" }).click();
    await page.getByRole("dialog").getByRole("textbox").fill(input);
    await page.getByRole("dialog").getByRole("textbox").press("Enter");
  }
  await expect(tab).toBeVisible({ timeout: 20000 });
  await dismissHubSetupWizard(page, 3000);
}

/** A call to `hub` with the session this page has there. */
function callOn<T>(page: Page, hub: string, path: string, body?: unknown): Promise<T> {
  return page.evaluate(async ({ url, path, body }) => {
    const { public_key } = await (await fetch(`${url}/info`)).json();
    const key = `wavvon:acct:${localStorage.getItem("wavvon:active_account_id")}:wavvon:token:${public_key}`;
    const token = sessionStorage.getItem(key) ?? localStorage.getItem(key);
    const res = await fetch(`${url}${path}`, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }, { url: hub, path, body }) as Promise<T>;
}

test("every hub a person is on learns their home hubs", async ({ page, browser }) => {
  test.skip(!SECOND, "needs a second hub: set WAVVON_E2E_SECOND_HUB_URL");
  test.setTimeout(180000);

  await page.goto("/");
  await expectInHub(page);
  await joinSecond(page, SECOND!);
  const { code } = await callOn<{ code: string }>(page, SECOND!, "/invites", {});

  const member = await newMemberPage(browser, uniqueName("Rita"), undefined, undefined, { homeHub: false });
  try {
    const id = await accountId(member.page);
    await joinSecond(member.page, `${SECOND}/join/${code}`);
    // No home hub chosen: only the profile was handed over.
    expect(await homeHubsOn(HUB_URL, id)).toBeNull();
    expect(await homeHubsOn(SECOND!, id)).toBeNull();

    await chooseHomeHub(member.page);
    await expect.poll(() => homeHubsOn(HUB_URL, id), { timeout: 10000 }).toEqual([HUB_URL]);
    await expect.poll(() => homeHubsOn(SECOND!, id), { timeout: 10000 }).toEqual([HUB_URL]);

    // What it is for (Wavvon-server#735): Maria, who met Rita on the second
    // hub and is on no other, asks her there; Rita finds it on her home hub.
    const maria = await newMemberPage(browser, uniqueName("Maria"), { url: SECOND!, inviteCode: code });
    try {
      const mariaId = await accountId(maria.page);
      await callOn(maria.page, SECOND!, "/friends", { target_public_key: id });
      await expect
        .poll(async () => JSON.stringify(await callOn(member.page, HUB_URL, "/friends/pending")), { timeout: 15000 })
        .toContain(mariaId);
    } finally {
      await maria.context.close();
    }
  } finally {
    await member.context.close();
  }

  // The owner chose the home hub first and entered the second hub after.
  const owner = await accountId(page);
  await expect.poll(() => homeHubsOn(SECOND!, owner), { timeout: 10000 }).toEqual(await homeHubsOn(HUB_URL, owner));
});
