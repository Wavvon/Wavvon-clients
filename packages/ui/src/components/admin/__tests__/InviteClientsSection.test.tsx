// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import {
  InviteClientsSection,
  inviteClientBody,
  moveInviteClient,
  type InviteClient,
  type InviteClientsActions,
} from "../InviteClientsSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const web: InviteClient = { id: "a", name: "Our web", address: "https://web.example", kind: "web", recommended: true, position: 0 };
const app: InviteClient = { id: "b", name: "Desktop", address: "", kind: "app", recommended: false, position: 1 };

function actions(over: Partial<InviteClientsActions> = {}): InviteClientsActions {
  return {
    list: vi.fn(() => Promise.resolve([web, app])),
    create: vi.fn(() => Promise.reject(new Error("not used"))),
    update: vi.fn(() => Promise.reject(new Error("not used"))),
    remove: vi.fn(() => Promise.resolve()),
    reorder: vi.fn((ids: string[]) => Promise.resolve(ids.map((id, position) => ({ ...(id === "a" ? web : app), position })))),
    ...over,
  };
}

async function mount(props: Parameters<typeof InviteClientsSection>[0]) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <InviteClientsSection {...props} />
      </I18nextProvider>,
    );
  });
  return { host, unmount: () => { act(() => root.unmount()); host.remove(); } };
}

function setValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

describe("moveInviteClient", () => {
  it("swaps with the neighbour and keeps every id", () => {
    expect(moveInviteClient(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(moveInviteClient(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
  });

  it("refuses to move past either end", () => {
    expect(moveInviteClient(["a", "b"], 0, -1)).toBeNull();
    expect(moveInviteClient(["a", "b"], 1, 1)).toBeNull();
  });
});

describe("inviteClientBody", () => {
  it("drops the address of an app entry and trims a web one", () => {
    expect(inviteClientBody({ name: " App ", kind: "app", address: "https://left.over", recommended: false }))
      .toEqual({ name: "App", kind: "app", address: "", recommended: false });
    expect(inviteClientBody({ name: "Web", kind: "web", address: " https://web.example ", recommended: true }))
      .toEqual({ name: "Web", kind: "web", address: "https://web.example", recommended: true });
  });
});

describe("the Open with section", () => {
  beforeAll(async () => {
    await initI18n("en");
  });

  it("is shown disabled with the reason on a hub without the capability", async () => {
    const { host, unmount } = await mount({ disabledReason: "This hub does not offer it yet" });
    expect(host.textContent).toContain("Open with…");
    expect(host.textContent).toContain("This hub does not offer it yet");
    const add = [...host.querySelectorAll("button")].find((b) => b.textContent === "Add")!;
    expect(add.disabled).toBe(true);
    expect([...host.querySelectorAll("input")].every((i) => i.disabled)).toBe(true);
    unmount();
  });

  it("lists the entries and moves one with every id in the new order", async () => {
    const a = actions();
    const { host, unmount } = await mount({ actions: a });
    expect(host.textContent).toContain("Our web · recommended");
    expect(host.textContent).toContain("https://web.example");
    expect(host.textContent).toContain("Installed app, opened by the wavvon:// invite link");
    const down = host.querySelector('button[aria-label="Move Our web down"]') as HTMLButtonElement;
    await act(async () => { down.click(); });
    expect(a.reorder).toHaveBeenCalledWith(["b", "a"]);
    unmount();
  });

  it("shows the hub's own words when it refuses an entry", async () => {
    const a = actions({ create: vi.fn(() => Promise.reject(new Error("a web client address must be http:// or https://"))) });
    const { host, unmount } = await mount({ actions: a });
    const [name, address] = [...host.querySelectorAll<HTMLInputElement>('input[type="text"], input[type="url"]')].slice(-2);
    await act(async () => { setValue(name, "FTP"); setValue(address, "ftp://files.example"); });
    const add = [...host.querySelectorAll("button")].find((b) => b.textContent === "Add")!;
    await act(async () => { add.click(); });
    expect(a.create).toHaveBeenCalledWith({ name: "FTP", kind: "web", address: "ftp://files.example", recommended: false });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("a web client address must be http:// or https://");
    unmount();
  });
});
