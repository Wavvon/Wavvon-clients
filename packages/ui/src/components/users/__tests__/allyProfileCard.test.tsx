// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, expect, it } from "vitest";
import { initI18n } from "@wavvon/i18n";
import { UserProfileCard } from "../UserProfileCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeAll(async () => { await initI18n("en"); });

async function card(profile: object): Promise<string> {
  const host = document.createElement("div");
  const root = createRoot(host);
  const actions = { getUserProfile: async () => ({ public_key: "ab", display_name: "Cam", joined_at: 1, roles: [], badges: [], ...profile }) as never };
  await act(async () => {
    root.render(<UserProfileCard pubkey="ab" actions={actions} channelId="c" fromHub="Faro" allianceRole="Officers" onClose={() => {}} />);
  });
  const text = host.textContent ?? "";
  act(() => root.unmount());
  return text;
}

it("shows an ally's hub and alliance role", async () => {
  const text = await card({});
  expect(text).toContain("Member of Faro");
  expect(text).toContain("Officers in the alliance");
});

it("says so when their hub does not answer, in place of what only it knows", async () => {
  const text = await card({ unreachable_hub: "Faro" });
  expect(text).toContain("Cam");
  expect(text).toContain("is not answering");
  expect(text).not.toContain("Joined");
});
