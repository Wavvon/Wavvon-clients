// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { EventsPanel } from "../EventsPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("EventsPanel", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("loads once while its parent re-renders with a new getEvents each time", async () => {
    let calls = 0;
    const el = document.createElement("div");
    const root = createRoot(el);
    const render = () =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <EventsPanel
            channelId="c1"
            myPubkey={null}
            canManage={() => false}
            canCreate={false}
            channels={[]}
            getEvents={() => { calls += 1; return Promise.resolve([]); }}
            deleteEvent={() => Promise.resolve()}
            rsvpEvent={() => Promise.resolve()}
            createEvent={() => Promise.reject(new Error("unused"))}
          />
        </I18nextProvider>,
      );
    await act(async () => { render(); });
    for (let i = 0; i < 5; i++) await act(async () => { render(); });
    expect(calls).toBe(1);
  });
});
