import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
import { expectInHub, hubApi } from "./helpers/live";

// P103 — every permission the hub offers has a name and a description in every
// language. The keys are built from the id the hub sends, so no check on the
// catalogues alone can see one missing: voice.kick showed its raw id for weeks.
test("every permission of the hub has its texts", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  const { permissions } = await hubApi<{ permissions: { id: string }[] }>(page, "/permissions");
  expect(permissions.length).toBeGreaterThan(50);
  const missing = ["en", "it", "es", "de"].flatMap((lang) => {
    const texts = JSON.parse(readFileSync(join(process.cwd(), `../../packages/i18n/${lang}.json`), "utf8")) as Record<string, string>;
    return permissions.flatMap(({ id }) =>
      [`hub.admin.roles.perm.${id}`, `hub.admin.roles.perm_desc.${id}`].filter((key) => !texts[key]).map((key) => `${lang}: ${key}`));
  });
  expect(missing).toEqual([]);
});
