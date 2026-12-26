// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import type { Hub, HubProfileSnapshot, ProfileDraftFields, ProfileEditorActions } from "../../../types";
import { ProfileEditorSection } from "../../settings/ProfileEditorSection";
import { DraftProvider } from "../../settings/SettingsDraft";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await initI18n();
});

const anna = { display_name: "Anna", bio: null, avatar: null } as unknown as ProfileDraftFields;

/** Opens the profile with `Anna` as the default name and `onHub` as the hub's; answers what waits to be
 *  saved, then after a new default name, then after Cancel. */
async function open(onHub: string) {
  let section: { changes: number; reset: () => void } | null = null;
  const changes = () => (section as { changes: number } | null)?.changes ?? 0;
  const actions = {
    getMyProfileOnHub: async () => ({ ...anna, display_name: onHub, badges: [], hides_badges: false }) as HubProfileSnapshot,
    updateMyProfileOnHub: vi.fn(async () => {}),
    noHubSessionError: "no_session",
    loadDefaultProfile: () => anna,
    saveDefaultProfile: () => {},
    listMyCertifications: async () => [],
  } as unknown as ProfileEditorActions;
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <DraftProvider value={(_id, s) => { section = s; }}>
          <ProfileEditorSection hubs={[{ hub_id: "h", hub_name: "Hub", hub_url: "https://h.example" } as Hub]} account={{ id: "a" } as never} isActive publicKey={"ab".repeat(32)} actions={actions} />
        </DraftProvider>
      </I18nextProvider>,
    );
  });
  const opened = changes();
  const name = host.querySelector<HTMLInputElement>("#profile-editor-name")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Anna B");
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const edited = changes();
  await act(async () => { (section as { reset: () => void } | null)!.reset(); });
  const cancelled = changes();
  await act(async () => { root.unmount(); });
  return { opened, edited, cancelled };
}

describe("a hub that follows the default card", () => {
  it("changes with it", async () => {
    expect(await open("Anna")).toEqual({ opened: 0, edited: 2, cancelled: 0 });
  });
  it("stops when its card is changed on another device, which is no edit to save here", async () => {
    expect(await open("Anna on the hub")).toEqual({ opened: 0, edited: 1, cancelled: 0 });
  });
});

/** Saves a new default name; `reads` is what the hub answers at each read, null when it is down. */
async function saveOver(reads: (string | null)[]) {
  let section: { save: () => Promise<void> } | null = null;
  let n = 0;
  const update = vi.fn(async (_id: string, _p: ProfileDraftFields) => {});
  const actions = {
    getMyProfileOnHub: async () => {
      const name = reads[Math.min(n++, reads.length - 1)];
      if (name === null) throw new Error("down");
      return { ...anna, display_name: name, badges: [], hides_badges: false } as unknown as HubProfileSnapshot;
    },
    updateMyProfileOnHub: update,
    noHubSessionError: "no_session",
    loadDefaultProfile: () => anna,
    saveDefaultProfile: () => {},
    listMyCertifications: async () => [],
  } as unknown as ProfileEditorActions;
  const host = document.createElement("div");
  const root = createRoot(host);
  const hubs = [{ hub_id: "h", hub_name: "Hub", hub_url: "https://h.example" } as Hub];
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <DraftProvider value={(_id, s) => { section = s as never; }}>
          <ProfileEditorSection hubs={hubs} account={{ id: "a" } as never} isActive publicKey={"ab".repeat(32)} actions={actions} />
        </DraftProvider>
      </I18nextProvider>,
    );
  });
  const name = host.querySelector<HTMLInputElement>("#profile-editor-name")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Anna B");
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { await (section as unknown as { save: () => Promise<void> }).save(); });
  const notice = host.querySelector("[role=status]")?.textContent ?? "";
  await act(async () => { root.unmount(); });
  return { written: update.mock.calls.map(([, p]) => p.display_name), notice };
}

describe("saving the card for all hubs", () => {
  it("reaches a hub that still mirrors it", async () => {
    expect(await saveOver(["Anna"])).toEqual({ written: ["Anna B"], notice: "" });
  });
  it("leaves the card a hub was given on another device while the page was open", async () => {
    expect(await saveOver(["Anna", "Anna elsewhere"])).toEqual({ written: [], notice: "" });
  });
  it("reaches a hub that was down at opening and is back", async () => {
    expect(await saveOver([null, "Anna"])).toEqual({ written: ["Anna B"], notice: "" });
  });
  it("names a hub that does not answer", async () => {
    const { written, notice } = await saveOver([null]);
    expect(written).toEqual([]);
    expect(notice).toContain("Hub did not answer");
  });
});

describe("saving to several hubs when one fails", () => {
  async function page(hubsReady?: boolean) {
    let section: { save: () => Promise<void> } | null = null;
    const cards: Record<string, string> = { h1: "Anna", h2: "Anna" };
    const down = new Set<string>();
    const actions = {
      getMyProfileOnHub: async (id: string) => ({ ...anna, display_name: cards[id], badges: [], hides_badges: false }) as unknown as HubProfileSnapshot,
      updateMyProfileOnHub: async (id: string, p: ProfileDraftFields) => {
        if (down.has(id)) throw new Error("down");
        cards[id] = p.display_name;
      },
      noHubSessionError: "no_session",
      loadDefaultProfile: () => anna,
      saveDefaultProfile: () => {},
      listMyCertifications: async () => [],
    } as unknown as ProfileEditorActions;
    const host = document.createElement("div");
    const root = createRoot(host);
    const hubs = ["h1", "h2"].map((id) => ({ hub_id: id, hub_name: `Hub ${id}`, hub_url: `https://${id}.example` }) as Hub);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DraftProvider value={(_id, s) => { section = s as never; }}>
            <ProfileEditorSection hubs={hubs} hubsReady={hubsReady} account={{ id: "a" } as never} isActive publicKey={"ab".repeat(32)} actions={actions} />
          </DraftProvider>
        </I18nextProvider>,
      );
    });
    return {
      host, cards, down,
      rename: (to: string) => act(async () => {
        const name = host.querySelector<HTMLInputElement>("#profile-editor-name")!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, to);
        name.dispatchEvent(new Event("input", { bubbles: true }));
      }),
      save: () => act(async () => { await (section as unknown as { save: () => Promise<void> }).save().catch(() => {}); }),
      dirty: () => section !== null,
      done: () => act(async () => { root.unmount(); }),
    };
  }

  it("gives the others the card, names the one that failed, and retries only that", async () => {
    const p = await page();
    await p.rename("Anna B");
    p.down.add("h1");
    await p.save();
    expect(p.cards).toEqual({ h1: "Anna", h2: "Anna B" });
    expect(p.host.querySelector(".error-text")!.textContent).toContain("Hub h1");
    expect(p.dirty()).toBe(true);
    p.down.clear();
    await p.save();
    expect(p.cards).toEqual({ h1: "Anna B", h2: "Anna B" });
    expect(p.dirty()).toBe(false);
    await p.done();
  });

  it("does not overwrite, on the retry, a card changed elsewhere meanwhile", async () => {
    const p = await page();
    await p.rename("Anna B");
    p.down.add("h2");
    await p.save();
    p.cards.h2 = "Anna elsewhere";
    p.down.clear();
    await p.save();
    expect(p.cards).toEqual({ h1: "Anna B", h2: "Anna elsewhere" });
    await p.done();
  });

  it("does not open before the app has gone through its hubs", async () => {
    const p = await page(false);
    expect(p.host.querySelector("#profile-editor-name")).toBeNull();
    await p.done();
  });
});
