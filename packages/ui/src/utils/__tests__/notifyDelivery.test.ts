import { describe, expect, it } from "vitest";
import { addressedToMe, notifyDelivery, type IncomingMessage } from "../notifyDelivery";
import type { NotifyMode } from "../../types";

const ME = "a".repeat(64);
const base: IncomingMessage = {
  mode: "all",
  own: false,
  addressed: false,
  inActiveChannel: false,
  dnd: false,
  focused: false,
};
const at = (mode: NotifyMode, over: Partial<IncomingMessage> = {}) =>
  notifyDelivery({ ...base, mode, ...over });
const NOTHING = { messageSound: false, mentionPing: false, systemNotification: false, unread: false, unreadMention: false };

describe("notifyDelivery", () => {
  it("all: a plain message in the background notifies without the mention sound", () => {
    expect(at("all")).toEqual({ ...NOTHING, systemNotification: true, unread: true });
  });

  it("all: a plain message with the window focused only marks unread", () => {
    expect(at("all", { focused: true })).toEqual({ ...NOTHING, unread: true });
  });

  it("all: a mention notifies and pings even with the window focused", () => {
    expect(at("all", { addressed: true, focused: true })).toEqual({
      ...NOTHING, mentionPing: true, systemNotification: true, unread: true, unreadMention: true,
    });
  });

  it("all: the open channel plays the message sound and nothing else", () => {
    expect(at("all", { inActiveChannel: true })).toEqual({ ...NOTHING, messageSound: true });
    expect(at("all", { inActiveChannel: true, addressed: true })).toEqual({ ...NOTHING, messageSound: true });
  });

  it("mentions: a plain message does nothing at all", () => {
    expect(at("mentions")).toEqual(NOTHING);
    expect(at("mentions", { inActiveChannel: true })).toEqual(NOTHING);
  });

  it("mentions: a mention or reply marks unread, pings and notifies", () => {
    expect(at("mentions", { addressed: true })).toEqual({
      ...NOTHING, mentionPing: true, systemNotification: true, unread: true, unreadMention: true,
    });
  });

  it("silent: nothing, not even for a mention", () => {
    for (const addressed of [false, true]) {
      expect(at("silent", { addressed })).toEqual(NOTHING);
      expect(at("silent", { addressed, inActiveChannel: true })).toEqual(NOTHING);
    }
  });

  it("do not disturb lowers every level one step", () => {
    expect(at("all", { dnd: true })).toEqual(at("mentions"));
    expect(at("all", { dnd: true, addressed: true })).toEqual(at("mentions", { addressed: true }));
    expect(at("mentions", { dnd: true, addressed: true })).toEqual(NOTHING);
    expect(at("silent", { dnd: true, addressed: true })).toEqual(NOTHING);
  });

  it("a notification always comes with an unread mark", () => {
    for (const mode of ["all", "mentions", "silent"] as NotifyMode[])
      for (const addressed of [false, true])
        for (const inActiveChannel of [false, true])
          for (const dnd of [false, true])
            for (const focused of [false, true]) {
              const d = at(mode, { addressed, inActiveChannel, dnd, focused });
              if (d.systemNotification || d.mentionPing) expect(d.unread).toBe(true);
            }
  });

  it("your own messages do nothing", () => {
    expect(at("all", { own: true })).toEqual(NOTHING);
    expect(at("all", { own: true, inActiveChannel: true })).toEqual(NOTHING);
  });
});

describe("addressedToMe", () => {
  const msg = (content: string, extra: object = {}) => ({ sender: "b".repeat(64), content, ...extra });

  it("is a mention by name or by key", () => {
    expect(addressedToMe(msg("hi @Anna"), "Anna", ME)).toBe(true);
    expect(addressedToMe(msg(`ping ${ME}`), "Anna", ME)).toBe(true);
    expect(addressedToMe(msg("hi all"), "Anna", ME)).toBe(false);
    expect(addressedToMe(msg("@Tournament Staff, who runs it?"), "Anna", ME, ["Tournament Staff"])).toBe(true);
    expect(addressedToMe(msg("@Tournament Staffing"), "Anna", ME, ["Tournament Staff"])).toBe(false);
  });

  it("is a reply to one of my messages", () => {
    const reply_to = { message_id: "m1", sender: ME, sender_name: "Anna", content_preview: "x" };
    expect(addressedToMe(msg("agreed", { reply_to }), "Anna", ME)).toBe(true);
    expect(addressedToMe(msg("agreed", { reply_to: { ...reply_to, sender: "c".repeat(64) } }), "Anna", ME)).toBe(false);
  });

  it("is never my own message", () => {
    expect(addressedToMe({ sender: ME, content: "@Anna" }, "Anna", ME)).toBe(false);
  });
});
