import { describe, it, expect, beforeEach, vi } from "vitest";
import { collectSyncedSettings, applySyncedSettings, markAgreed, markSavedHubsSynced, settingsToPush, unsentSettings, SYNCED_KEYS } from "../syncedSettings";
import { setActiveAccountId } from "../../identity/store";

const store: Record<string, string> = {};
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => { store[k] = v; },
  removeItem: (k: string) => { delete store[k]; },
});

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  setActiveAccountId("acct-1");
});

describe("collectSyncedSettings", () => {
  it("omits keys that were never set, so no-opinion never overwrites a choice", () => {
    expect(collectSyncedSettings()).toEqual({});
  });

  it("reads scoped and unscoped keys from their real homes", () => {
    localStorage.setItem("wavvon_language", "it");
    localStorage.setItem("wavvon:acct:acct-1:wavvon.mentionPing", "0");
    expect(collectSyncedSettings()).toEqual({
      "wavvon_language": "it",
      "wavvon.mentionPing": "0",
    });
  });

  it("does not carry device-bound settings", () => {
    localStorage.setItem("wavvon.audioInputDevice", "mic-abc");
    localStorage.setItem("wavvon:acct:acct-1:wavvon.drafts", "{}");
    expect(collectSyncedSettings()).toEqual({});
    expect(SYNCED_KEYS.map((k) => k.key)).not.toContain("wavvon.audioInputDevice");
    expect(SYNCED_KEYS.map((k) => k.key)).not.toContain("wavvon.drafts");
  });
});

describe("applySyncedSettings", () => {
  it("writes scoped keys under the active account and unscoped ones bare", () => {
    applySyncedSettings({ "wavvon_language": "de", "wavvon.voiceSounds": "0" });
    expect(store["wavvon_language"]).toBe("de");
    expect(store["wavvon:acct:acct-1:wavvon.voiceSounds"]).toBe("0");
  });

  it("reports a change only when a value actually differs", () => {
    expect(applySyncedSettings({ "wavvon_language": "es" })).toBe(true);
    expect(applySyncedSettings({ "wavvon_language": "es" })).toBe(false);
  });

  it("merges rather than clears: absent keys are left alone", () => {
    localStorage.setItem("wavvon_language", "it");
    applySyncedSettings({ "wavvon.voiceSounds": "0" });
    expect(store["wavvon_language"]).toBe("it");
  });

  it("ignores keys outside the allowlist", () => {
    applySyncedSettings({ "wavvon.audioInputDevice": "mic-from-another-machine" });
    expect(store["wavvon.audioInputDevice"]).toBeUndefined();
  });

  it("does not call a pulled value a change when it is what unset already means (#751)", () => {
    expect(applySyncedSettings({ "wavvon.hideBirthdays": "false" })).toBe(false);
    expect(applySyncedSettings({ "wavvon.hideBirthdays": "true" })).toBe(true);
    expect(applySyncedSettings({ "wavvon.hideBirthdays": "false" })).toBe(true);
  });

  it("round-trips a full snapshot", () => {
    localStorage.setItem("wavvon:appearance", '{"slot":"midnight","skin":null}');
    localStorage.setItem("wavvon:acct:acct-1:wavvon.hideBirthdays", "true");
    const snapshot = collectSyncedSettings();
    for (const k of Object.keys(store)) delete store[k];
    expect(applySyncedSettings(snapshot)).toBe(true);
    expect(collectSyncedSettings()).toEqual(snapshot);
  });
});

describe("the pulled hub list (#686)", () => {
  const a = { hub_id: "a", hub_url: "https://a.example" };
  const b = { hub_id: "b", hub_url: "https://b.example" };
  const c = { hub_id: "c", hub_url: "https://c.example" };
  const HUBS = "wavvon:acct:acct-1:wavvon:saved_hubs";
  const hubs = () => JSON.parse(collectSyncedSettings()["wavvon:saved_hubs"]);
  const pull = (list: unknown[]) => applySyncedSettings({ "wavvon:saved_hubs": JSON.stringify(list) });

  it("keeps a hub joined in a browser that never synced, after the ones from other devices", () => {
    localStorage.setItem(HUBS, JSON.stringify([c]));
    pull([a, b]);
    expect(hubs()).toEqual([a, b, c]);
  });

  it("drops a hub another device removed instead of bringing it back", () => {
    localStorage.setItem(HUBS, JSON.stringify([a, b]));
    pull([a, b]);
    pull([a]);
    expect(hubs()).toEqual([a]);
  });

  it("keeps a hub joined here since the last sync", () => {
    pull([a]);
    localStorage.setItem(HUBS, JSON.stringify([a, c]));
    pull([a]);
    expect(hubs()).toEqual([a, c]);
  });

  it("drops a hub this browser pushed once another device has removed it", () => {
    localStorage.setItem(HUBS, JSON.stringify([a, c]));
    markSavedHubsSynced(collectSyncedSettings());
    pull([a]);
    expect(hubs()).toEqual([a]);
  });

  it("does not bring back a hub left here before the push went out", () => {
    pull([a, b]);
    localStorage.setItem(HUBS, JSON.stringify([a]));
    pull([a, b, c]);
    expect(hubs()).toEqual([a, c]);
  });

  it("takes the remote list as it is when it already holds every local hub", () => {
    pull([a]);
    expect(pull([b, a])).toBe(true);
    expect(hubs()).toEqual([b, a]);
    expect(pull([b, a])).toBe(false);
  });
});

describe("the last change to arrive wins, setting by setting (#1163)", () => {
  const CARD = "wavvon.defaultProfile";
  const card = (name: string) => JSON.stringify({ display_name: name });
  const setCard = (name: string) => localStorage.setItem(`wavvon:acct:acct-1:${CARD}`, card(name));

  it("brings the card for all hubs to another device", () => {
    expect(applySyncedSettings({ [CARD]: card("anna") })).toBe(true);
    expect(collectSyncedSettings()[CARD]).toBe(card("anna"));
    expect(unsentSettings()).toEqual({});
  });

  it("pushes only what changed here, over what another device sent meanwhile", () => {
    applySyncedSettings({ [CARD]: card("anna"), wavvon_language: "it" });
    localStorage.setItem("wavvon_language", "de");
    expect(unsentSettings()).toEqual({ wavvon_language: "de" });
    expect(settingsToPush({ [CARD]: card("anna bis"), wavvon_language: "it" }, unsentSettings()))
      .toEqual({ [CARD]: card("anna bis"), wavvon_language: "de" });
  });

  it("does not undo a change that never reached the hubs", () => {
    applySyncedSettings({ [CARD]: card("anna") });
    setCard("bea");
    expect(applySyncedSettings({ [CARD]: card("anna") })).toBe(false);
    expect(collectSyncedSettings()[CARD]).toBe(card("bea"));
    markAgreed(unsentSettings());
    expect(unsentSettings()).toEqual({});
    applySyncedSettings({ [CARD]: card("carla") });
    expect(collectSyncedSettings()[CARD]).toBe(card("carla"));
  });

  it("takes the hubs' values on a device that never synced", () => {
    setCard("seeded from a hub");
    applySyncedSettings({ [CARD]: card("anna") });
    expect(collectSyncedSettings()[CARD]).toBe(card("anna"));
  });
});
