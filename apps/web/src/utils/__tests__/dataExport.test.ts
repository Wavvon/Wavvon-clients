import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Conversation, DmMessageFull } from "../../types";
import type { IdentityKeyFile } from "@wavvon/sdk";
import { assembleArchive, type ArchiveFetchers } from "../dataExport";
import { setActiveAccountId } from "../../identity/store";

const localStorageData: Record<string, string> = {};
vi.stubGlobal("localStorage", {
  getItem: (k: string) => localStorageData[k] ?? null,
  setItem: (k: string, v: string) => { localStorageData[k] = v; },
  removeItem: (k: string) => { delete localStorageData[k]; },
});

beforeEach(() => {
  for (const k of Object.keys(localStorageData)) delete localStorageData[k];
});

const MY_PUBKEY = "me-pubkey";
const PEER_PUBKEY = "peer-pubkey";

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: "conv-1",
    conv_type: "dm",
    members: [MY_PUBKEY, PEER_PUBKEY],
    created_at: 1000,
    last_activity_at: 1000,
    ...overrides,
  };
}

function makeMessage(overrides: Partial<DmMessageFull> = {}): DmMessageFull {
  return {
    id: "m1",
    conversation_id: "conv-1",
    sender: PEER_PUBKEY,
    sender_name: null,
    content: "hi",
    created_at: 1234,
    ...overrides,
  };
}

function makeFetchers(overrides: Partial<ArchiveFetchers> = {}): ArchiveFetchers {
  return {
    loadIdentity: () => Promise.resolve({ id: MY_PUBKEY, keys: { device_label: "Laptop" } as IdentityKeyFile, security_nonce: 0, security_level: 0 }),
    getHomeHubDesignation: () => Promise.resolve(null),
    listDevices: () => Promise.resolve({ certs: [], revocations: [] }),
    readPrefs: () => Promise.resolve(null),
    listConversations: () => Promise.resolve([]),
    getDmMessages: () => Promise.resolve([]),
    loadSavedHubs: () => [],
    listThemes: () => Promise.resolve([]),
    listLanguages: () => Promise.resolve([]),
    ...overrides,
  };
}

describe("assembleArchive", () => {
  it("collects all conversations and reports progress", async () => {
    const conv1 = makeConversation({ id: "c1" });
    const conv2 = makeConversation({ id: "c2", members: [MY_PUBKEY, "other-peer"] });
    const getDmMessages = vi.fn((conversationId: string) =>
      Promise.resolve([makeMessage({ conversation_id: conversationId, sender: MY_PUBKEY, content: `body-${conversationId}` })]),
    );
    const onProgress = vi.fn();

    const doc = await assembleArchive(
      { onProgress },
      makeFetchers({
        listConversations: () => Promise.resolve([conv1, conv2]),
        getDmMessages,
      }),
    );

    expect(doc.version).toBe(1);
    expect(doc.kind).toBe("full-archive");
    expect(doc.dms).toHaveLength(2);
    expect(doc.dms[0].messages[0].body).toBe("body-c1");
    expect(doc.dms[1].messages[0].body).toBe("body-c2");
    expect(onProgress).toHaveBeenCalledWith(0, 2);
    expect(onProgress).toHaveBeenCalledWith(2, 2);
  });

  it("aborts without producing a partial archive when a conversation fetch fails", async () => {
    const conv1 = makeConversation({ id: "c1" });
    const conv2 = makeConversation({ id: "c2" });
    const getDmMessages = vi.fn((conversationId: string) => {
      if (conversationId === "c2") return Promise.reject(new Error("network down"));
      return Promise.resolve([]);
    });

    await expect(
      assembleArchive(
        {},
        makeFetchers({
          listConversations: () => Promise.resolve([conv1, conv2]),
          getDmMessages,
        }),
      ),
    ).rejects.toThrow("network down");
  });

  it("aborts when it has no identity to export", async () => {
    await expect(
      assembleArchive({}, makeFetchers({ loadIdentity: () => Promise.resolve(null) })),
    ).rejects.toThrow();
  });

  it("aborts when the device-cert fetch fails, before touching conversations", async () => {
    const listConversations = vi.fn(() => Promise.resolve([]));
    await expect(
      assembleArchive(
        {},
        makeFetchers({
          listDevices: () => Promise.reject(new Error("hub unreachable")),
          listConversations,
        }),
      ),
    ).rejects.toThrow("hub unreachable");
    expect(listConversations).not.toHaveBeenCalled();
  });
});

describe("assembleArchive — identity and synced prefs", () => {
  it("names the identity by its id and carries no key", async () => {
    const doc = await assembleArchive({}, makeFetchers());
    expect(doc.identity).toEqual({ identity_id: MY_PUBKEY, account_label: undefined, device_label: "Laptop" });
    expect(JSON.stringify(doc.identity)).not.toMatch(/seed|secret/);
  });

  it("includes the synced prefs the home hubs hold", async () => {
    const doc = await assembleArchive({}, makeFetchers({
      readPrefs: () => Promise.resolve({ blocked_users: ["abc123"], voice_settings: { vad_threshold: 0.05 } }),
    }));
    expect(doc.prefs.hub_synced).toEqual({ blocked_users: ["abc123"], voice_settings: { vad_threshold: 0.05 } });
  });

  it("leaves hub_synced and gap_note null when nothing has been published yet", async () => {
    const doc = await assembleArchive({}, makeFetchers());
    expect(doc.prefs.hub_synced).toBeNull();
    expect(doc.prefs.gap_note).toBeNull();
  });
});
