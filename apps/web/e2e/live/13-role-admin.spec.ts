import { test, expect } from "@playwright/test";
import { expectInHub, hubApi, uniqueName, openRolesAdmin, createRoleInEditor, saveRole, deleteSelectedRole } from "./helpers/live";

// P13 — create / edit-permissions / delete a role from the web Roles admin.

type Role = { id: string; name: string; permissions: string[] };

test("create a role with a permission, edit its permissions, then delete it", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openRolesAdmin(page);

  const roleName = uniqueName("Mod");
  const editor = await createRoleInEditor(page, roleName);
  const findRole = async () =>
    (await hubApi<Role[]>(page, "/roles")).find((r) => r.name === roleName);
  await expect.poll(async () => (await findRole())?.id).toBeTruthy();

  // One switch gives a whole section.
  await editor.getByRole("tab", { name: "Permissions" }).click();
  await editor.getByRole("switch", { name: "All of Moderation", exact: true }).click();
  await saveRole(page);
  await expect.poll(async () => (await findRole())?.permissions).toEqual(
    expect.arrayContaining(["moderation.mute", "moderation.kick", "moderation.ban.permanent"]),
  );

  // Open, it still changes them one by one.
  await editor.getByRole("button", { name: /^Moderation/ }).click();
  await editor.getByRole("switch", { name: "Ban members permanently", exact: true }).uncheck();
  await saveRole(page);
  await expect.poll(async () => (await findRole())?.permissions).not.toContain("moderation.ban.permanent");
  expect((await findRole())?.permissions).toContain("moderation.kick");

  await deleteSelectedRole(page);
  await expect(page.getByRole("button", { name: `Edit ${roleName}` })).toHaveCount(0);
  await expect.poll(async () => await findRole()).toBeFalsy();
});
