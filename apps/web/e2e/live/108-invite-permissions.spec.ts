import { test, expect } from "@playwright/test";
import { openHubAdminSection } from "../helpers/settings";
import { expectInHub, hubApi, listRow, newMemberPage, openRolesAdmin, selectRole, uniqueName } from "./helpers/live";

// P108: creating and revoking invites are two permissions, and a role on an
// invite needs "Manage roles" (clients#1234).

const shot = async (page: import("@playwright/test").Page, name: string) => {
  if (process.env.WAVVON_SHOTS) await page.screenshot({ path: `${process.env.WAVVON_SHOTS}/${name}.png` });
};

test.use({ actionTimeout: 10000 });

test("a member who may only create invites makes one and cannot take it back", async ({ page: owner, browser }) => {
  test.setTimeout(90000);
  await owner.goto("/");
  await expectInHub(owner);
  const roleName = uniqueName("Inviter");
  const role = await hubApi<{ id: string }>(owner, "/roles", { method: "POST", body: { name: roleName, permissions: ["invites.create"], priority: 3 } });
  const low = await hubApi<{ id: string }>(owner, "/roles", { method: "POST", body: { name: uniqueName("Low"), permissions: [], priority: 1 } });
  const { context, page } = await newMemberPage(browser, uniqueName("Inviter"));
  try {
    // Both permissions stand in the role editor, told apart.
    await openRolesAdmin(owner);
    const editor = await selectRole(owner, roleName);
    await editor.getByRole("tab", { name: "Permissions" }).click();
    await editor.getByRole("button", { name: /^Members and roles/ }).click();
    await expect(editor.getByText("Create invites", { exact: true })).toBeVisible();
    await expect(editor.getByText("Revoke invites", { exact: true })).toBeVisible();
    await shot(owner, "invite-role-editor");

    const me = (await hubApi<{ public_key: string }>(page, "/me")).public_key;
    await hubApi(owner, `/users/${me}/roles/${role.id}`, { method: "PUT" });
    await page.reload();

    await page.locator(".hub-header-button").click();
    await page.getByText("Invite people", { exact: true }).click();
    const modal = page.getByRole("dialog", { name: "Invite people" });
    await expect(modal.getByRole("combobox")).toBeDisabled();
    await expect(modal.getByText(/Manage roles/)).toBeVisible();
    await shot(page, "invite-quick");
    await modal.getByRole("button", { name: /Create/ }).click();
    const code = /join\/([\w-]+)/.exec((await modal.locator("code").textContent()) ?? "")![1];
    await modal.getByRole("button", { name: "Close" }).click();

    await page.locator(".hub-header-button").click();
    await page.getByRole("button", { name: "Hub settings" }).click();
    await openHubAdminSection(page, "Invites");
    await expect(page.getByText(/You see the links you created/)).toBeVisible();
    const row = page.locator(".jn-link-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(code);
    await expect(row.getByRole("button", { name: "Revoke" })).toBeDisabled();
    await expect(listRow(page, "Role").getByRole("combobox")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Create the link" }).or(page.getByRole("button", { name: /^Create/ })).first()).toBeEnabled();
    await shot(page, "invite-page");

    // The hub holds the same line for a client that would not.
    await expect(hubApi(page, `/invites/${code}`, { method: "DELETE" })).rejects.toThrow();
    await expect(hubApi(page, "/invites", { method: "POST", body: { grant_role_id: low.id } })).rejects.toThrow();
  } finally {
    await context.close();
    await hubApi(owner, `/roles/${role.id}`, { method: "DELETE" }).catch(() => undefined);
    await hubApi(owner, `/roles/${low.id}`, { method: "DELETE" }).catch(() => undefined);
  }
});
