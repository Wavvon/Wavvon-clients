// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { DmView, type DmItemMessage } from "../DmView";
import type { DmMessage } from "../../../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = "aa".repeat(32);
const PEER = "bb".repeat(32);
const at = (id: string, sender: string, ts: number, extra: Partial<DmMessage>): DmMessage => ({
  id, sender, sender_name: null, content: "", timestamp: ts, is_encrypted: true, ...extra,
});

async function mount(messages: DmMessage[], onSendItem?: (c: string, i: DmItemMessage) => Promise<void>) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <DmView
          selectedConversation={{ id: "c1", members: [ME, PEER] } as never}
          dmMessages={{ c1: messages }}
          publicKey={ME}
          blockedUsers={new Set()}
          users={[]}
          knownDisplayNames={new Set()}
          myDisplayName="Me"
          pendingAttachments={[]}
          inputText=""
          dmTypingByKey={{}}
          messagesEndRef={createRef()}
          onSetPendingAttachments={() => {}}
          onAttachFiles={() => {}}
          onInputTextChange={() => {}}
          onPingDmTyping={() => {}}
          onSendDm={() => {}}
          onOpenImage={() => {}}
          onSendItem={onSendItem}
        />
      </I18nextProvider>,
    );
  });
  return el;
}

const POLL = { type: "poll" as const, id: "p1", question: "Pizza o sushi?", options: [{ id: "0", text: "Pizza" }, { id: "1", text: "Sushi" }], max_choices: 1 };

describe("a DM offers polls and events like any chat (Wavvon-server#712)", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("shows a poll as its card with the tally, hides the votes, and sends a vote encrypted", async () => {
    const sent: DmItemMessage[] = [];
    const el = await mount(
      [
        at("m1", PEER, 1, { content: "📊 Poll: Pizza o sushi?", poll: POLL }),
        at("m2", PEER, 2, { content: "Voted: Sushi", poll: { type: "vote", poll_id: "p1", option_ids: ["1"] } }),
      ],
      async (_, item) => { sent.push(item); },
    );
    expect(el.textContent).toContain("Pizza o sushi?");
    expect(el.textContent).not.toContain("Voted: Sushi");
    const pizza = [...el.querySelectorAll("button")].find((b) => b.textContent?.includes("Pizza"));
    expect(pizza).toBeTruthy();
    await act(async () => { pizza!.click(); });
    expect(sent).toHaveLength(1);
    expect(sent[0].poll).toEqual({ type: "vote", poll_id: "p1", option_ids: ["0"] });
    expect(sent[0].content).toContain("Pizza");
  });

  it("offers neither polls nor events where the app sends no items", async () => {
    const el = await mount([at("m1", PEER, 1, { content: "📊 Poll: Pizza o sushi?", poll: POLL })]);
    expect(el.textContent).toContain("📊 Poll: Pizza o sushi?");
    expect(el.textContent).not.toContain(i18n.t("events.panel.create"));
  });
});
