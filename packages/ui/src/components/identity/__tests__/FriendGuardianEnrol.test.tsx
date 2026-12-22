// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { GuardianInvite } from "../../../identityTypes";
import { FriendGuardianEnrol, type FriendGuardianActions } from "../FriendGuardianEnrol";
import { GuardianInviteCard } from "../GuardianInviteCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  act(() => createRoot(host).render(node));
  return host;
}

function friends(list: GuardianInvite[]): FriendGuardianActions & { fire: () => void; list: GuardianInvite[] } {
  let listener = () => undefined as void;
  const api = {
    list,
    candidates: async () => [{ id: "anna", name: "Anna" }, { id: "ben", name: "Ben" }, { id: "cleo", name: "Cleo" }],
    invites: () => api.list,
    invite: vi.fn(async (id: string, name: string) => { api.list = [...api.list, { friendId: id, name, invitedAt: 1, accepted: false }]; }),
    forget: vi.fn(),
    add: vi.fn(async () => "factor-1"),
    subscribe: (fn: () => void) => { listener = fn; return () => undefined; },
    fire: () => listener(),
  };
  return api;
}

const options = (host: HTMLElement) => [...host.querySelectorAll("option")].map((o) => o.textContent);

describe("a friend as a guardian, in the wizard", () => {
  it("offers only friends not asked yet and not already guardians, and invites the one picked", async () => {
    const f = friends([{ friendId: "ben", name: "Ben", invitedAt: 1, accepted: false }]);
    const host = mount(<FriendGuardianEnrol friends={f} inPolicy={["cleo"]} onAdded={() => undefined} onCancel={() => undefined} />);
    await flush();
    expect(options(host).slice(1)).toEqual(["Anna"]);
    expect(host.textContent).toContain("Ben");
    expect(host.querySelector(".btn-primary")?.hasAttribute("disabled")).toBe(true);

    const select = host.querySelector("select")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "anna");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => host.querySelector<HTMLButtonElement>(".st-field-row .btn-primary")!.click());
    await flush();
    expect(f.invite).toHaveBeenCalledWith("anna", "Anna");
    expect(host.querySelectorAll(".recovery-guardian-list li")).toHaveLength(2);
  });

  it("adds a friend only once their acceptance arrived", async () => {
    const f = friends([{ friendId: "ben", name: "Ben", invitedAt: 1, accepted: false }]);
    const onAdded = vi.fn();
    const host = mount(<FriendGuardianEnrol friends={f} inPolicy={[]} onAdded={onAdded} onCancel={() => undefined} />);
    await flush();
    const row = () => host.querySelector(".recovery-guardian-list li")!;
    expect(row().querySelector(".btn-primary")).toBeNull();

    f.list = [{ friendId: "ben", name: "Ben", invitedAt: 1, accepted: true }];
    act(() => f.fire());
    await act(async () => row().querySelector<HTMLButtonElement>(".btn-primary")!.click());
    await flush();
    expect(f.add).toHaveBeenCalledWith("ben");
    expect(onAdded).toHaveBeenCalledWith({ factorId: "factor-1", friendId: "ben", name: "Ben" });
  });
});

describe("a guardian invitation in a DM", () => {
  it("answers once, and shows the answer instead of the buttons", async () => {
    const onAnswer = vi.fn(async () => undefined);
    const host = mount(<GuardianInviteCard name="Anna" onAnswer={onAnswer} />);
    const [decline, accept] = [...host.querySelectorAll("button")];
    expect(decline).toBeTruthy();
    await act(async () => accept.click());
    expect(onAnswer).toHaveBeenCalledWith(true);

    const answered = mount(<GuardianInviteCard name="Anna" answered="accepted" onAnswer={onAnswer} />);
    expect(answered.querySelectorAll("button")).toHaveLength(0);
  });

  it("shows why an answer could not be sent", async () => {
    const host = mount(<GuardianInviteCard name="Anna" onAnswer={async () => { throw new Error("no devices"); }} />);
    await act(async () => host.querySelectorAll("button")[1].click());
    expect(host.querySelector("[role=alert]")?.textContent).toContain("no devices");
  });
});
