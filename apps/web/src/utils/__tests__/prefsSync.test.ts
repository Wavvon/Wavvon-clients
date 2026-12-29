import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ account: "a", answer: null as ((v: unknown) => void) | null, pushed: [] as unknown[] }));

vi.mock("../../identity/store", () => ({
  getActiveAccountId: () => state.account,
  loadIdentity: async () => ({}),
  identityKeys: async () => ({ blobKey: new Uint8Array(32) }),
}));
vi.mock("../../platform/hubClients", () => ({ SESSION_RETRY: {} }));
vi.mock("../../platform/commands/identity", () => ({ readOwnHomeHubs: async () => ["https://home.example"] }));
vi.mock("@wavvon/sdk", () => ({
  HubUnavailableError: class extends Error {},
  PrefsBlobSync: class {
    contents = {};
    pull = () => new Promise((resolve) => { state.answer = resolve; });
    push = async (c: unknown) => { state.pushed.push(c); return true; };
  },
}));

import { pullDefaultProfile, startPrefsSync } from "../prefsSync";
import { loadDefaultProfile } from "../profiles";

const store: Record<string, string> = {};
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => { store[k] = v; },
  removeItem: (k: string) => { delete store[k]; },
});

const card = (name: string) => ({ contents: { settings: { "wavvon.defaultProfile": JSON.stringify({ display_name: name }) } } });

describe("switching account while the home hub is asked", () => {
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
    state.account = "b";
    state.pushed = [];
    state.answer = null;
  });

  it("does not give the card of one account to the other", async () => {
    const pulled = pullDefaultProfile();
    await vi.waitFor(() => expect(state.answer).not.toBeNull());
    state.account = "a";
    state.answer!(card("Second"));
    await pulled;
    expect(loadDefaultProfile("a")).toBeNull();
  });

  it("neither reads nor sends the other account's settings at the start", async () => {
    const started = startPrefsSync(() => {});
    await vi.waitFor(() => expect(state.answer).not.toBeNull());
    state.account = "a";
    state.answer!(card("Second"));
    expect(await started).toBeNull();
    expect(loadDefaultProfile("a")).toBeNull();
    expect(state.pushed).toEqual([]);
  });

  it("takes the card when the account is still the same", async () => {
    const pulled = pullDefaultProfile();
    await vi.waitFor(() => expect(state.answer).not.toBeNull());
    state.answer!(card("Second"));
    await pulled;
    expect(loadDefaultProfile("b")?.display_name).toBe("Second");
  });
});
