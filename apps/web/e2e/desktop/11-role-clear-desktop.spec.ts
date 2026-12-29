import { test, expect } from "@playwright/test";
import { inviteLink } from "./helpers/hubLinks";
import { expectInHub, hubApi, HUB_URL, openRolesAdmin, saveRole, selectRole, uniqueName } from "../live/helpers/live";
import { attachDesktopOnFailure, launchDesktopApp, type DesktopApp } from "./helpers/desktopApp";
import { createDesktopIdentity, joinHub } from "./helpers/onboardDesktop";

// D11 — a role loses its group, colour and icon from the desktop. The shell
// read "clear it" as "not changed", so the page said Saved and the hub kept
// the old value (Wavvon-clients#1240). Web sends it right on its own.

interface Role { id: string; name: string; color: string | null; icon: string | null; category_id: string | null; permissions: string[] }

test.describe("desktop role editor", () => {
  let desktop: DesktopApp;

  test.beforeAll(async () => {
    desktop = await launchDesktopApp();
  });

  // eslint-disable-next-line no-empty-pattern
  test.afterEach(async ({}, testInfo) => {
    await attachDesktopOnFailure(desktop, testInfo);
  });

  test.afterAll(async () => {
    await desktop?.close();
  });

  test("a role is made in a new group, then loses group, colour and icon", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    await expectInHub(page);
    const roles = () => hubApi<Role[]>(page, "/roles");

    // The desktop joins as someone who may manage roles.
    const { permissions: all } = await hubApi<{ permissions: { id: string }[] }>(page, "/permissions");
    const manager = await hubApi<Role>(page, "/roles", {
      method: "POST",
      body: { name: uniqueName("mgr"), permissions: all.map((p) => p.id), priority: 500 },
    });
    const invite = await hubApi<{ code: string }>(page, "/invites", { method: "POST", body: { grant_role_id: manager.id } });

    const d = desktop.page;
    const who = uniqueName("Deskrole");
    await createDesktopIdentity(d, who);
    await joinHub(d, who, inviteLink(HUB_URL, invite.code), { homeHub: false });

    const name = uniqueName("drole");
    const group = uniqueName("dgroup");
    const made = async () => (await roles()).find((r) => r.name === name);

    // Straight to Roles: who holds one used to be loaded by the Members page only.
    await openRolesAdmin(d);
    const managerRow = d.locator(".pp-role-row").filter({ hasText: manager.name });
    await managerRow.getByRole("button", { name: "1 member", exact: true }).click();
    await expect(d.getByRole("tab", { name: "Members · 1" })).toHaveAttribute("aria-selected", "true");
    await expect(d.locator(".settings-content")).toContainText(who);
    await d.locator(".settings-back").click();
    await d.getByRole("button", { name: "+ New role", exact: true }).click();
    const editor = d.locator(".settings-content");
    const nameField = editor.getByRole("textbox", { name: "Name", exact: true });
    await expect(nameField).toHaveValue("");
    await expect(nameField).toBeFocused();
    await nameField.fill(name);
    await editor.getByRole("radio", { name: "#27ae60" }).click();
    await editor.getByRole("combobox", { name: "Group" }).selectOption({ label: "+ New role group" });
    await editor.getByRole("textbox", { name: "Name of the new group" }).fill(group);
    await editor.getByRole("button", { name: "Add", exact: true }).click();
    await editor.getByRole("tab", { name: "Permissions" }).click();
    await editor.getByRole("switch", { name: "All of Messages", exact: true }).click();
    await saveRole(d);

    const groups = await hubApi<{ id: string; name: string }[]>(page, "/role-categories");
    const groupId = groups.find((g) => g.name === group)!.id;
    await expect.poll(made).toMatchObject({ color: "#27ae60", category_id: groupId });
    expect((await made())!.permissions).toContain("messages.manage");
    await hubApi(page, `/roles/${(await made())!.id}`, { method: "PATCH", body: { icon: "🎮" } });

    await d.keyboard.press("Escape");
    await openRolesAdmin(d);
    await selectRole(d, name);
    await editor.getByRole("tab", { name: "Appearance" }).click();
    await editor.getByRole("combobox", { name: "Group" }).selectOption({ label: "No group" });
    await editor.getByRole("button", { name: "Clear", exact: true }).click();
    // The chosen colour, pressed again, is taken off.
    await editor.getByRole("radio", { name: "#27ae60" }).click();
    await saveRole(d);
    await expect.poll(made).toMatchObject({ color: null, icon: null, category_id: null });
  });
});
