import { expect, type Page } from "@playwright/test";
import { dismissHubSetupWizard } from "./live";

/** The second hub some specs need; they skip without it. */
export const SECOND = process.env.WAVVON_E2E_SECOND_HUB_URL;

export const accountId = (page: Page) => page.evaluate(() => localStorage.getItem("wavvon:active_account_id")!);

export async function joinSecond(page: Page, input: string) {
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
export function callOn<T>(page: Page, hub: string, path: string, body?: unknown, method = body ? "POST" : "GET"): Promise<T> {
  return page.evaluate(async ({ url, path, body, method }) => {
    const { public_key } = await (await fetch(`${url}/info`)).json();
    const key = `wavvon:acct:${localStorage.getItem("wavvon:active_account_id")}:wavvon:token:${public_key}`;
    const token = sessionStorage.getItem(key) ?? localStorage.getItem(key);
    const res = await fetch(`${url}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }, { url: hub, path, body, method }) as Promise<T>;
}
