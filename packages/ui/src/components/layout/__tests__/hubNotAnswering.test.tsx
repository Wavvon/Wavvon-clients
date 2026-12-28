// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { expect, it } from "vitest";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { HubDrawer } from "../HubDrawer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("says in the hub list which hub does not answer", async () => {
  await initI18n("en");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const hub = (id: string) => ({ hub_id: id, hub_name: id, hub_url: `https://${id}`, hub_icon: null }) as never;
  await act(async () => {
    root.render(<I18nextProvider i18n={i18n}><HubDrawer
      hubs={[hub("up"), hub("down")]} layout={{ pinned: [], folders: [] }} onLayoutChange={() => {}}
      unreadByHub={{}} noticeByHub={{}} mentionsByHub={{}} activeHubId="up" offlineHubIds={new Set(["down"])}
      onSwitchHub={() => {}} onHubContextMenu={() => {}} onClose={() => {}}
    /></I18nextProvider>);
  });
  const row = (id: string) => [...document.querySelectorAll(".hub-drawer-row")].find((r) => r.textContent!.includes(id))!;
  expect(row("down").textContent).toContain(i18n.t("hubs.not_answering"));
  expect(row("up").textContent).not.toContain(i18n.t("hubs.not_answering"));
  act(() => root.unmount());
  host.remove();
});
