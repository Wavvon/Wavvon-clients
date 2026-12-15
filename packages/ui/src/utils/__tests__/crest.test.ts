import { describe, expect, it } from "vitest";
import { absoluteCrest, applyCrestChoice, crestBackground, loadCrestOptions } from "../crest";

const def = {
  enabled: true,
  hub_name: "Clan",
  levels: [
    { level: 0, name: "", kind: "editor" as const, icon: "⚔", text: "CLAN", colors: ["#112233"] },
    { level: 2, name: "Veteran", kind: "image" as const, colors: [], image_url: "/crest/image/2", alt: "V" },
  ],
};

function getJsonFrom(table: Record<string, unknown>) {
  return async (url: string) => table[url] ?? null;
}

describe("crest helpers", () => {
  it("makes a cached image path absolute and leaves full URLs alone", () => {
    const u = { crest: { image_url: "/crests/image/ab" } } as never;
    expect(absoluteCrest(u, "https://hub.example/")).toMatchObject({ crest: { image_url: "https://hub.example/crests/image/ab" } });
    const full = { crest: { image_url: "https://x/y" } } as never;
    expect(absoluteCrest(full, "https://hub.example")).toBe(full);
  });

  it("drops anything that is not #rrggbb", () => {
    expect(crestBackground(["red", "#aabbcc"])).toBe("#aabbcc");
    expect(crestBackground(["#000000", "#ffffff"])).toContain("linear-gradient");
    expect(crestBackground(["url(x)"])).toBeUndefined();
  });

  it("offers only hubs that give a crest and say the member holds one", async () => {
    const options = await loadCrestOptions(
      ["https://a", "https://b", "https://c"],
      "me",
      getJsonFrom({
        "https://a/crest": def,
        "https://a/crest/me": { level: 2 },
        "https://b/crest": def,
        "https://c/crest/me": { level: 0 },
      }),
    );
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({ hub_url: "https://a", level: 2, level_name: "Veteran", kind: "image", image_url: "https://a/crest/image/2" });
  });

  it("falls back to level 0's look for a level with none of its own", async () => {
    const [o] = await loadCrestOptions(["https://a"], "me", getJsonFrom({ "https://a/crest": def, "https://a/crest/me": { level: 1 } }));
    expect(o).toMatchObject({ level: 1, kind: "editor", text: "CLAN" });
  });

  it("tells only hubs with hub.crest, and one refusal leaves the rest", async () => {
    const told: string[] = [];
    await applyCrestChoice(
      ["https://old", "https://new", "https://refuses"],
      "https://a",
      getJsonFrom({
        "https://old/info": { capabilities: [] },
        "https://new/info": { capabilities: ["hub.crest"] },
        "https://refuses/info": { capabilities: ["hub.crest"] },
      }),
      async (url) => {
        if (url === "https://refuses") throw new Error("400");
        told.push(url);
      },
    );
    expect(told).toEqual(["https://new"]);
  });
});
