import { describe, expect, it } from "vitest";
import { markdownToPlain } from "../plainText";

describe("markdownToPlain", () => {
  it("drops emphasis and keeps the words", () => {
    expect(markdownToPlain("**Welcome to Wavvon HQ!** This is _the_ hub.")).toBe("Welcome to Wavvon HQ! This is the hub.");
  });

  it("keeps link text and code, not the syntax", () => {
    expect(markdownToPlain("See [the wiki](https://example.org) and `a < b`")).toBe("See the wiki and a < b");
  });

  it("flattens lists, quotes and line breaks into one line", () => {
    expect(markdownToPlain("> quoted\n\n- one\n- two")).toBe("quoted one two");
  });

  it("keeps raw html as typed, as the message shows it", () => {
    expect(markdownToPlain("hi <b>there</b>")).toBe("hi <b>there</b>");
  });

  it("leaves a cut-off preview readable", () => {
    expect(markdownToPlain("**Welcome to Wav")).toBe("**Welcome to Wav");
  });
});
