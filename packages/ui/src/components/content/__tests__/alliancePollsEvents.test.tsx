// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { AllianceView, type AllianceChatActions } from "../AllianceView";
import type { AllianceSharedChannel, Message, Poll } from "../../../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CHANNEL = { channel_id: "c1", channel_name: "piazza", hub_name: "Orbita 8" } as AllianceSharedChannel;
const POLL: Poll = {
  id: "p1", channel_id: "c1", question: "Sabato o domenica?",
  options: [{ id: "0", text: "Sabato", vote_count: 1, voted: false }, { id: "1", text: "Domenica", vote_count: 0, voted: false }],
  total_votes: 1, created_by: "bb", created_at: 1, ends_at: null, is_deleted: false,
};
const CARD = { id: "m1", channel_id: "c1", sender: "hub", content: "**Poll:** Sabato o domenica?", created_at: 1 } as Message;

async function mount(chat: AllianceChatActions | undefined) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <AllianceView
          selectedAllianceChannel={{ alliance_id: "al1", alliance_name: "Patto", channel: CHANNEL }}
          allianceMessages={[CARD]}
          inputText=""
          knownDisplayNames={new Set()}
          myDisplayName={null}
          onInputTextChange={() => {}}
          onSendAllianceMessage={() => {}}
          onOpenImage={() => {}}
          scrollback={{ ref: { current: null }, onScroll: () => {} }}
          chat={chat}
        />
      </I18nextProvider>,
    );
  });
  await act(async () => { await Promise.resolve(); });
  return { host, done: () => { act(() => root.unmount()); host.remove(); } };
}

describe("an alliance channel is a chat like any other (Wavvon-clients#843)", () => {
  beforeAll(async () => { await initI18n("en"); });

  it("shows the poll behind its card and votes through the alliance", async () => {
    const vote = vi.fn(async () => ({ ...POLL, total_votes: 2 }));
    const chat: AllianceChatActions = {
      polls: { list: vi.fn(async () => [POLL]), create: vi.fn(), vote },
      events: { list: vi.fn(async () => []), create: vi.fn(), rsvp: vi.fn() },
    };
    const m = await mount(chat);
    expect(chat.polls!.list).toHaveBeenCalledWith("al1", "c1");
    expect(m.host.textContent).toContain("Domenica");
    const option = [...m.host.querySelectorAll("button")].find((b) => b.textContent?.includes("Domenica"));
    await act(async () => { option!.click(); });
    expect(vote).toHaveBeenCalledWith("al1", "c1", "p1", "1");
    const events = [...m.host.querySelectorAll("button")].find((b) => b.textContent === i18n.t("events.panel.title"));
    expect(events).toBeDefined();
    await act(async () => { events!.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(chat.events!.list).toHaveBeenCalledWith("al1", "c1", expect.anything());
    expect(m.host.textContent).toContain(i18n.t("events.panel.create"));
    m.done();
  });

  it("offers neither where the hub lacks the capabilities", async () => {
    const m = await mount(undefined);
    expect(m.host.textContent).not.toContain("Domenica");
    expect([...m.host.querySelectorAll("button")].some((b) => b.textContent === i18n.t("events.panel.title"))).toBe(false);
    m.done();
  });
});
