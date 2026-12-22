import { describe, expect, it } from "vitest";
import { pollCardQuestion } from "../pollCard";

describe("pollCardQuestion", () => {
  it("reads a card, and one an allied hub's member made", () => {
    expect(pollCardQuestion("**Poll:** Sabato?")).toBe("Sabato?");
    expect(pollCardQuestion("[Hana via hub-b] **Poll:** Sabato?")).toBe("Sabato?");
  });
  it("is null for any other message", () => {
    expect(pollCardQuestion("[Hana via hub-b] ciao")).toBeNull();
    expect(pollCardQuestion("see **Poll:** below")).toBeNull();
    expect(pollCardQuestion(null)).toBeNull();
  });
});
