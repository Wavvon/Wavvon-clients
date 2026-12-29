import { test, expect } from "@playwright/test";

// Creating an identity makes keys and nothing else: no phrase, no home hub, no
// recovery (identity-control-ux.md §1). A friend who followed an invite link
// goes straight in; nothing here talks to a hub, so this needs no mocks.

test("an invite link creates an identity and goes straight in", async ({ page }) => {
  await page.goto("/join/ABCD1234");
  await page.getByRole("button", { name: /^Create an identity/ }).click();

  await expect(page.getByRole("heading", { name: "Set up your profile" })).toBeVisible();
  await expect(page.getByText(/recovery phrase/i)).toHaveCount(0);
});

// Without an invite the new identity is named first; there is still no phrase.
test("without an invite the identity is named, and no phrase is shown", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Create an identity/ }).click();

  await expect(page.getByRole("heading", { name: "Name this account" })).toBeVisible();
  await expect(page.getByText(/recovery phrase/i)).toHaveCount(0);
});
