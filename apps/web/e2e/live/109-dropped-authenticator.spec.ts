import { createHmac } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { hubApi, newMemberPage, uniqueName } from "./helpers/live";

// P109: an authenticator confirmed in a setup that is dropped leaves the hub
// (clients#1236), which holds eight of them at most; the signed one stays.

function codeNow(base32: string): string {
  const bits = [...base32].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac("sha1", key).update(step).digest();
  const at = mac[19]! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

test.use({ actionTimeout: 15_000 });

test("an authenticator that is not kept leaves the hub", async ({ browser }) => {
  test.setTimeout(180_000);
  const { context, page } = await newMemberPage(browser, uniqueName("Totp"));
  try {
    const id = (await hubApi<{ public_key: string }>(page, "/me")).public_key;
    const held = async () => (await hubApi<{ totp: { state: string }[] }>(page, `/identity/${id}/recovery/guardians`)).totp.filter((f) => f.state === "active").length;
    await page.locator(".user-menu-trigger:visible").click();
    await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
    await openSettingsSection(page, "Identity & recovery");
    const wizard = page.getByRole("dialog", { name: "Set up recovery" });
    const enrol = async (p: Page, leave = false) => {
      await p.getByRole("button", { name: "Set up recovery" }).first().click();
      await wizard.getByRole("button", { name: /^Authenticator app/ }).click();
      const next = wizard.locator(".recovery-enrol").getByRole("button", { name: "Next" });
      // A development build enrols twice, so the secret may change once under us.
      await expect(async () => {
        const secret = (await wizard.locator(".recovery-enrol code").textContent())!;
        await wizard.getByLabel("6-digit code").fill(codeNow(secret));
        await wizard.getByRole("button", { name: "Check code", exact: true }).click({ timeout: 2000 });
        await expect(next).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 15_000 });
      if (leave) {
        // Confirmed but not added yet: it is found again where it was.
        await openSettingsSection(p, "Appearance");
        await openSettingsSection(p, "Identity & recovery");
      }
      await next.click();
      await expect(wizard.locator(".recovery-guardian-list li")).toHaveCount(1);
    };
    for (let i = 0; i < 9; i++) {
      await enrol(page);
      if (i === 0) expect(await held()).toBe(1);
      await wizard.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("button", { name: "Discard" }).click();
      await expect(wizard).toHaveCount(0);
      await expect.poll(held).toBe(0);
    }
    await enrol(page);
    await wizard.getByRole("button", { name: "Remove", exact: true }).click();
    await expect.poll(held).toBe(0);
    await wizard.getByRole("button", { name: "Cancel" }).click();

    await enrol(page, true);
    await wizard.getByRole("button", { name: "Sign and save" }).click();
    await expect(wizard).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByText(/1 of 1 guardians/)).toBeVisible();
    expect(await held()).toBe(1);
  } finally {
    await context.close();
  }
});
