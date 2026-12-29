// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../commands/hubs", () => ({
  listHubs: () => [
    { hub_id: "hub-a", hub_name: "Ritrovo" },
    { hub_id: "hub-b", hub_name: "Officina" },
  ],
}));

import { onIdentitySocketEvent } from "../identityStatus";
import { getScoped } from "../../utils/accountScope";

const notices = () => JSON.parse(getScoped("wavvon.identityNotices") ?? "[]") as { kind: string; hubId?: string; hubName?: string }[];
const frame = (hash: string) => ({
  type: "recovery_admin_decision_needed",
  identity_id: "ab".repeat(32),
  request_id: "r",
  request_hash: hash,
  factor_id: "admin-1",
  device_label: "Phone",
  opened_at: 1,
});

beforeEach(() => localStorage.clear());

describe("a recovery waiting for a hub's admins", () => {
  it("becomes one notice per hub, named after the hub", () => {
    onIdentitySocketEvent(frame("h1"), "hub-a");
    onIdentitySocketEvent(frame("h2"), "hub-a");
    onIdentitySocketEvent(frame("h3"), "hub-b");
    const admin = notices().filter((n) => n.kind === "recovery_admin_pending");
    expect(admin.map((n) => [n.hubId, n.hubName])).toEqual([["hub-a", "Ritrovo"], ["hub-b", "Officina"]]);
  });

  it("needs the hub it came from", () => {
    onIdentitySocketEvent(frame("h1"));
    expect(notices()).toEqual([]);
  });
});
