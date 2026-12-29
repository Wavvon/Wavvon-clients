// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import type { MemberAdminInfo, RoleCategory, RoleInfo } from "../../../types";
import { DraftProvider, useDraftRegistry, type DraftState } from "../../settings/SettingsDraft";
import { RolesSection, type RolesSectionActions } from "../RolesSection";
import { placeBeside, movableRoles } from "../RoleOrderEditor";
import { NEW_ROLE } from "../roleDraft";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const role = (id: string, name: string, priority: number, over: Partial<RoleInfo> = {}) =>
  ({ id, name, priority, permissions: [], display_separately: false, color: null, icon: null, category_id: null, talk_power: 0, ...over }) as unknown as RoleInfo;
const group = (id: string, name: string, position: number) => ({ id, name, position, color: null, icon: null, created_at: 0 }) as RoleCategory;
const EVERYONE = role("builtin-everyone", "everyone", 0);
const CATALOGUE = [
  { id: "messages.send", category: "messages" },
  { id: "messages.manage", category: "messages" },
  { id: "voice.join", category: "voice" },
] as never;

function fakeHub(roles: RoleInfo[], groups: RoleCategory[]) {
  const state = { roles: [...roles], groups: [...groups] };
  const actions = {
    listRoles: async () => state.roles,
    listRoleCategories: async () => state.groups,
    listPermissionCatalogue: async () => CATALOGUE,
    createRole: vi.fn(async (input: { name: string; permissions: string[]; priority: number }) => {
      const made = role(`r${state.roles.length}`, input.name, input.priority, { permissions: input.permissions });
      state.roles.push(made);
      return made;
    }),
    updateRole: vi.fn(async (id: string, patch: object) => {
      state.roles = state.roles.map((r) => (r.id === id ? { ...r, ...patch } : r));
      return state.roles.find((r) => r.id === id)!;
    }),
    deleteRole: vi.fn(async () => {}),
    createRoleCategory: vi.fn(async ({ name, position }: { name: string; position: number }) => {
      const made = group(`g${state.groups.length}`, name, position);
      state.groups.push(made);
      return made;
    }),
    updateRoleCategory: vi.fn(),
    deleteRoleCategory: vi.fn(async () => {}),
    assignRoleToUser: vi.fn(async () => {}),
    removeRoleFromUser: vi.fn(async () => {}),
  };
  return { state, actions };
}

async function open(actions: unknown, members: MemberAdminInfo[] = [], canGrant?: (p: string) => boolean) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const draft: { current: DraftState | null } = { current: null };
  function Page() {
    const { register, state } = useDraftRegistry();
    draft.current = state;
    return (
      <DraftProvider value={register}>
        <RolesSection actions={actions as RolesSectionActions} myMaxPriority={1000} members={members} canGrant={canGrant} />
      </DraftProvider>
    );
  }
  const root = createRoot(host);
  await act(async () => { root.render(<I18nextProvider i18n={i18n}><Page /></I18nextProvider>); });
  const button = (text: string) => [...host.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === text)!;
  return {
    host,
    draft,
    button,
    click: (text: string) => act(async () => { button(text).click(); }),
    field: (label: string) => host.querySelector(`[aria-label="${label}"]`) as HTMLInputElement,
    type: (el: HTMLInputElement | HTMLSelectElement, value: string) =>
      act(async () => {
        const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
        el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
      }),
    save: () => act(async () => { draft.current!.onSave(); }),
    groupText: (name: string) =>
      [...host.querySelectorAll(".pp-role-drop")].find((g) => g.querySelector("h2")?.textContent === name)?.textContent,
    done: () => { act(() => root.unmount()); host.remove(); },
  };
}

beforeAll(async () => { await initI18n("en"); });

describe("the list of roles", () => {
  it("keeps @everyone under No group when every other role has one", async () => {
    const { actions } = fakeHub([role("a", "Admin", 50, { category_id: "g" }), EVERYONE], [group("g", "Staff", 0)]);
    const p = await open(actions);
    expect(p.groupText("Staff")).toContain("Admin");
    expect(p.groupText("Staff")).not.toContain("everyone");
    expect(p.groupText("No group")).toContain("everyone");
    p.done();
  });

  it("keeps @everyone out of an empty last group", async () => {
    const { actions } = fakeHub([role("a", "Admin", 50), EVERYONE], [group("g", "Staff", 0)]);
    const p = await open(actions);
    expect(p.groupText("Staff")).toContain("No roles in this group.");
    p.done();
  });

  it("opens a role on its members from the member count", async () => {
    const r = role("a", "Admin", 50);
    const { actions } = fakeHub([r, EVERYONE], []);
    const p = await open(actions, [{ public_key: "k1", display_name: "Ada", roles: [r] } as unknown as MemberAdminInfo]);
    await p.click("1 member");
    expect(p.host.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Members · 1");
    expect(p.host.textContent).toContain("Ada");
    p.done();
  });
});

describe("a new role", () => {
  it("starts with an empty name and is made on the hub only by Save", async () => {
    const { actions } = fakeHub([EVERYONE], []);
    const p = await open(actions);
    await p.click("+ New role");
    expect(p.field("Name").value).toBe("");
    expect(p.draft.current!.dirty).toBe(false);
    expect(actions.createRole).not.toHaveBeenCalled();
    await p.type(p.field("Name"), "Moderators");
    await p.save();
    expect(actions.createRole).toHaveBeenCalledTimes(1);
    expect(actions.createRole.mock.calls[0][0]).toMatchObject({ name: "Moderators", permissions: [] });
    expect(p.draft.current!.dirty).toBe(false);
    p.done();
  });

  it("is refused without a name, with the reason", async () => {
    const { actions } = fakeHub([EVERYONE], []);
    const p = await open(actions);
    await p.click("+ New role");
    await p.click("Permissions");
    await act(async () => { p.field("All of Voice").click(); });
    await p.save();
    expect(actions.createRole).not.toHaveBeenCalled();
    expect(p.draft.current!.error).toBe("Give the role a name.");
    await p.click("Appearance");
    await p.type(p.field("Name"), "M");
    expect(p.draft.current!.error).toBeNull();
    p.done();
  });

  it("clears the refusal of an existing role as soon as a name is written", async () => {
    const { actions } = fakeHub([role("a", "Admin", 50), EVERYONE], []);
    const p = await open(actions);
    await p.click("Edit Admin");
    await p.click("Appearance");
    await p.type(p.field("Name"), "");
    await p.save();
    expect(p.draft.current!.error).toBe("Give the role a name.");
    await p.type(p.field("Name"), "Boss");
    expect(p.draft.current!.error).toBeNull();
    p.done();
  });

  it("is made once when a later step fails and Save is pressed again", async () => {
    const { actions, state } = fakeHub([EVERYONE], []);
    actions.updateRole.mockRejectedValueOnce(new Error("down"));
    const p = await open(actions);
    await p.click("+ New role");
    await p.type(p.field("Name"), "Moderators");
    await act(async () => { p.host.querySelector<HTMLInputElement>('[aria-label="#27ae60"]')!.click(); });
    await p.save();
    expect(p.draft.current!.error).toBeTruthy();
    await p.save();
    expect(actions.createRole).toHaveBeenCalledTimes(1);
    expect(state.roles.at(-1)).toMatchObject({ name: "Moderators", color: "#27ae60" });
    p.done();
  });

  it("is made in a group named on its own page", async () => {
    const { actions, state } = fakeHub([EVERYONE], []);
    const p = await open(actions);
    await p.click("+ New role");
    await p.type(p.field("Name"), "Moderators");
    await p.type(p.field("Group"), "+");
    await p.type(p.field("Name of the new group"), "Staff");
    await p.click("Add");
    expect(actions.createRoleCategory).not.toHaveBeenCalled();
    await p.save();
    expect(state.groups.map((g) => g.name)).toEqual(["Staff"]);
    expect(state.roles.at(-1)).toMatchObject({ name: "Moderators", category_id: state.groups[0].id });
    p.done();
  });
});

describe("a role's permissions", () => {
  it("are given and taken a section at a time", async () => {
    const { actions, state } = fakeHub([role("a", "Admin", 50, { permissions: ["messages.send"] }), EVERYONE], []);
    const p = await open(actions);
    await p.click("Edit Admin");
    const all = p.field("All of Messages");
    expect(all.checked).toBe(false);
    expect(all.indeterminate).toBe(true);
    await act(async () => { all.click(); });
    await p.save();
    expect(state.roles[0].permissions).toEqual(["messages.send", "messages.manage"]);
    await act(async () => { p.field("All of Messages").click(); });
    await p.save();
    expect(state.roles[0].permissions).toEqual([]);
    p.done();
  });

  it("change only for the rows a search shows", async () => {
    const { actions, state } = fakeHub([role("a", "Admin", 50), EVERYONE], []);
    const p = await open(actions);
    await p.click("Edit Admin");
    await p.type(p.field("Search for a permission"), "manage others");
    await act(async () => { p.field("All of Messages").click(); });
    await p.save();
    expect(state.roles[0].permissions).toEqual(["messages.manage"]);
    p.done();
  });
});

describe("someone who does not hold every permission", () => {
  it("gives a whole section without the ones they lack, and takes it back", async () => {
    const { actions, state } = fakeHub([role("a", "Admin", 50), EVERYONE], []);
    const p = await open(actions, [], (id) => id === "messages.send");
    await p.click("Edit Admin");
    await act(async () => { p.field("All of Messages").click(); });
    await p.save();
    expect(state.roles[0].permissions).toEqual(["messages.send"]);
    expect(p.field("All of Voice").disabled).toBe(true);
    await act(async () => { p.field("All of Messages").click(); });
    await p.save();
    expect(state.roles[0].permissions).toEqual([]);
    p.done();
  });
});

describe("a group named and not confirmed", () => {
  async function typed() {
    const hub = fakeHub([EVERYONE], []);
    const p = await open(hub.actions);
    await p.click("+ New role");
    await p.type(p.field("Name"), "Moderators");
    await p.type(p.field("Group"), "+");
    const field = p.field("Name of the new group");
    await p.type(field, "Staff");
    await act(async () => { field.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    return { ...hub, p };
  }

  it("is made with Save all the same", async () => {
    const { state, p } = await typed();
    await p.save();
    expect(state.groups.map((g) => g.name)).toEqual(["Staff"]);
    p.done();
  });

  it("is not made when another group is chosen after all", async () => {
    const { state, p } = await typed();
    await p.type(p.field("Group"), "");
    await p.save();
    expect(state.groups).toEqual([]);
    expect(state.roles.at(-1)).toMatchObject({ name: "Moderators", category_id: null });
    p.done();
  });

  it("stays when it is chosen again from the menu", async () => {
    const { state, p } = await typed();
    const made = p.field("Group").value;
    await p.type(p.field("Group"), "+");
    await p.type(p.field("Group"), made);
    await p.save();
    expect(p.draft.current!.error).toBeNull();
    expect(state.groups.map((g) => g.name)).toEqual(["Staff"]);
    expect(state.roles.at(-1)).toMatchObject({ category_id: state.groups[0].id });
    p.done();
  });

  it("goes away with the new role it was for", async () => {
    const { p } = await typed();
    await p.click("Discard");
    expect(p.draft.current!.dirty).toBe(false);
    p.done();
  });
});

describe("a role dropped beside one of another group", () => {
  it("takes the place before or after it", () => {
    expect(placeBeside(["a", "b", "c"], "c", "a", false)).toEqual(["c", "a", "b"]);
    expect(placeBeside(["a", "b", "c"], "c", "a", true)).toEqual(["a", "c", "b"]);
    expect(placeBeside(["a", "b", "c"], "b", "a", true)).toBeNull();
  });

  it("changes no order on a group that has no role to stand beside", () => {
    expect(placeBeside(["a", "b"], "a", "group:g", false)).toBeNull();
  });

  it("never counts the role still being written", () => {
    expect(movableRoles([NEW_ROLE, role("a", "A", 5)], 1000).map((r) => r.id)).toEqual(["a"]);
  });
});
