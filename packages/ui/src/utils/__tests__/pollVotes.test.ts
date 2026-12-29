import { describe, expect, it } from "vitest";
import { pollOfCard } from "../pollCard";
import { withVotes } from "../pollVotes";
import type { Poll } from "../../types";

const poll = (id: string, created_at: number, question = "Pizza?"): Poll => ({
  id, channel_id: "c", question, created_by: "a", created_at, ends_at: null, is_deleted: false, total_votes: 1,
  options: [{ id: "y", text: "Yes", vote_count: 1, voted: true }, { id: "n", text: "No", vote_count: 0, voted: false }],
});

describe("pollOfCard", () => {
  const card = (created_at: number) => ({ content: "**Poll:** Pizza?", created_at });

  it("tells two polls with the same question apart by when they were posted", () => {
    const dated = [poll("new", 1_800_000_500), poll("old", 1_800_000_000), poll("other", 1_800_000_000, "Pasta?")];
    expect(pollOfCard(dated, card(1_800_000_000_400))?.id).toBe("old");
    expect(pollOfCard(dated, card(1_800_000_500_400))?.id).toBe("new");
  });

  it("finds nothing once its own poll is deleted, even with the same question asked again", () => {
    expect(pollOfCard([poll("new", 1_800_000_500)], card(1_800_000_000_400))).toBeUndefined();
    expect(pollOfCard([poll("new", 1_800_000_002)], card(1_800_000_000_400))).toBeUndefined();
    expect(pollOfCard([poll("old", 1_800_000_000)], card(1_800_000_002_400))).toBeUndefined();
  });

  it("goes by the id the card carries: two polls with one question in one second", () => {
    const twins = [poll("a", 1_800_000_000), poll("b", 1_800_000_000)];
    expect(pollOfCard(twins, { ...card(1_800_000_000_400), poll_id: "b" })?.id).toBe("b");
    expect(pollOfCard(twins, { ...card(1_800_000_000_400), poll_id: "a" })?.id).toBe("a");
    expect(pollOfCard(twins, { ...card(1_800_000_000_400), poll_id: "gone" })).toBeUndefined();
  });

  it("finds nothing for another message or an unknown question", () => {
    expect(pollOfCard([poll("p", 1)], { content: "Pizza?", created_at: 1 })).toBeUndefined();
    expect(pollOfCard([], card(1))).toBeUndefined();
  });
});

describe("withVotes", () => {
  it("takes the counts and keeps the reader's own vote", () => {
    const after = withVotes(poll("p", 1), { channel_id: "c", poll_id: "p", totals: { y: 1, n: 2 } });
    expect(after.total_votes).toBe(3);
    expect(after.options.map((o) => [o.vote_count, o.voted])).toEqual([[1, true], [2, false]]);
  });

  it("leaves another poll alone", () => {
    const p = poll("p", 1);
    expect(withVotes(p, { channel_id: "c", poll_id: "q", totals: {} })).toBe(p);
  });
});
