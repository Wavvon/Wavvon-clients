import { describe, expect, it } from "vitest";
import { tallyDmItems } from "../dmItems";
import type { DmMessage } from "../../types";

const msg = (id: string, sender: string, timestamp: number, extra: Partial<DmMessage>): DmMessage => ({
  id, sender, sender_name: null, content: "", timestamp, is_encrypted: true, ...extra,
});
const POLL = { type: "poll" as const, id: "p1", question: "Sabato?", options: [{ id: "0", text: "Sì" }, { id: "1", text: "No" }], max_choices: 1, ends_at: 100 };

describe("polls and events in a DM are tallied by the reader (wire-format.md, DM plaintext)", () => {
  it("counts each person's latest valid vote, before the poll ends", () => {
    const items = tallyDmItems([
      msg("m1", "aa", 1, { poll: POLL }),
      msg("m2", "bb", 2, { poll: { type: "vote", poll_id: "p1", option_ids: ["0"] } }),
      msg("m3", "bb", 3, { poll: { type: "vote", poll_id: "p1", option_ids: ["1"] } }),
      msg("m4", "aa", 4, { poll: { type: "vote", poll_id: "p1", option_ids: ["1"] } }),
      msg("m5", "cc", 5, { poll: { type: "vote", poll_id: "p1", option_ids: ["0", "1"] } }),
      msg("m6", "dd", 6, { poll: { type: "vote", poll_id: "p1", option_ids: ["9"] } }),
      msg("m7", "ee", 100, { poll: { type: "vote", poll_id: "p1", option_ids: ["0"] } }),
      msg("m8", "ff", 7, { poll: { type: "vote", poll_id: "nope", option_ids: ["0"] } }),
    ], "aa", "conv");
    const poll = items.pollOf.get("m1")!;
    expect(poll.options.map((o) => [o.vote_count, o.voted])).toEqual([[0, false], [2, true]]);
    expect(poll.total_votes).toBe(2);
    expect(poll.created_by).toBe("aa");
    expect([...items.hidden].sort()).toEqual(["m2", "m3", "m4", "m5", "m6", "m7", "m8"]);
  });

  it("marks our messages the other side could not open, and hides the notice", () => {
    const items = tallyDmItems([
      msg("m1", "aa", 1, {}),
      msg("m2", "bb", 2, { unopened: ["m1"] }),
      msg("m3", "aa", 3, { unopened: ["m9"] }),
    ], "aa", "conv");
    expect([...items.unopened]).toEqual(["m1"]);
    expect([...items.hidden].sort()).toEqual(["m2", "m3"]);
  });

  it("takes a vote back with an empty choice, and orders by time, not arrival", () => {
    const items = tallyDmItems([
      msg("m3", "bb", 3, { poll: { type: "vote", poll_id: "p1", option_ids: [] } }),
      msg("m1", "aa", 1, { poll: POLL }),
      msg("m2", "bb", 2, { poll: { type: "vote", poll_id: "p1", option_ids: ["0"] } }),
    ], "bb", "conv");
    const poll = items.pollOf.get("m1")!;
    expect(poll.total_votes).toBe(0);
    expect(poll.options.every((o) => !o.voted && o.vote_count === 0)).toBe(true);
  });

  it("counts answers to an event the same way, and only for an event in the conversation", () => {
    const items = tallyDmItems([
      msg("e", "aa", 1, { event: { type: "event", id: "e1", title: "Cena", starts_at: 50, location: "Da Mario" } }),
      msg("r1", "bb", 2, { event: { type: "rsvp", event_id: "e1", status: "maybe" } }),
      msg("r2", "bb", 3, { event: { type: "rsvp", event_id: "e1", status: "going" } }),
      msg("r3", "aa", 4, { event: { type: "rsvp", event_id: "e1", status: "not_going" } }),
      msg("r4", "cc", 5, { event: { type: "rsvp", event_id: "other", status: "going" } }),
    ], "bb", "conv");
    const event = items.eventOf.get("e")!;
    expect(event.rsvp_counts).toEqual({ going: 1, maybe: 0, not_going: 1 });
    expect(event.my_rsvp).toBe("going");
    expect(event.location).toBe("Da Mario");
    expect(event.channel_id).toBe("conv");
  });
});
