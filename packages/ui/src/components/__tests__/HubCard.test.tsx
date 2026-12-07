import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HubCard } from "../HubCard";
import type { HubCardData } from "../../utils/hubCard";

const base: HubCardData = {
  hubUrl: "https://clan.example",
  name: "Clan",
  onlineCount: 3,
  memberCount: 120,
  languages: [],
  tags: ["boardgames", "fps"],
  ladder: [],
  way: "join",
  disclosures: [],
};

describe("HubCard", () => {
  it("puts the counts under the name and before the description", () => {
    const html = renderToStaticMarkup(<HubCard data={{ ...base, description: "A clan" }} />);
    const at = ["<h3>", "hubcard-counts", "A clan"].map((k) => html.indexOf(k));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("shows the emoji instead of the hash, and the hash for a tag without one", () => {
    const html = renderToStaticMarkup(<HubCard data={{ ...base, tagEmoji: { boardgames: "🎲" } }} />);
    expect(html).toContain("🎲 boardgames");
    expect(html).toContain("#fps");
    expect(html).not.toContain("#boardgames");
  });

  it("shows the creation month only when the hub serves it", () => {
    expect(renderToStaticMarkup(<HubCard data={base} />)).not.toContain("hub_card.created");
    expect(renderToStaticMarkup(<HubCard data={{ ...base, createdAt: 1_700_000_000 }} />)).toContain("hub_card.created");
  });

  it("centres the action", () => {
    expect(renderToStaticMarkup(<HubCard data={base} action={<button>go</button>} />)).toContain("hubcard-action");
  });
});
