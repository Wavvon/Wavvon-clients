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

/** Opens the profile with `Anna` as the default name and `onHub` as the hub's; answers what waits to be saved. */
async function open(onHub: string) {
  let follows: string[] = [];
  let changes = 0;
  const actions = {
    getMyProfileOnHub: async () => ({ ...anna, display_name: onHub, badges: [], hides_badges: false }) as HubProfileSnapshot,
    updateMyProfileOnHub: vi.fn(async () => {}),
    noHubSessionError: "no_session",
    loadDefaultProfile: () => anna,
    saveDefaultProfile: () => {},
    loadFollowsDefault: () => follows,
    saveFollowsDefault: (ids: string[]) => { follows = ids; },
    listMyCertifications: async () => [],
  } as unknown as ProfileEditorActions;
  const root = createRoot(document.createElement("div"));
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <DraftProvider value={(_id, section) => { changes = section?.changes ?? 0; }}>
          <ProfileEditorSection hubs={[{ hub_id: "h", hub_name: "Hub", hub_url: "https://h.example" } as Hub]} account={{ id: "a" } as never} isActive publicKey={"ab".repeat(32)} actions={actions} />
        </DraftProvider>
      </I18nextProvider>,
    );
  });
  await act(async () => { root.unmount(); });
  return { changes, follows };
}

describe("a hub that follows the default card", () => {
  it("is not stored, so a card changed on another device is not an unsaved edit", async () => {
    expect(await open("Anna")).toEqual({ changes: 0, follows: [] });
    expect(await open("Anna on the hub")).toEqual({ changes: 0, follows: [] });
  });
});
