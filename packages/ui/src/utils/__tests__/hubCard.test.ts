import { describe, expect, it } from "vitest";
import { createdMonth, loadHubCard, tagLabel } from "../hubCard";

const H = "https://clan.example";
const crest = {
  enabled: true,
  hub_name: "Clan",
  show_join_button: true,
  member_count_approx: 120,
  online_count: 7,
  levels: [
    { level: 0, name: "", kind: "editor" as const, text: "CLAN", colors: ["#112233"] },
    { level: 1, name: "Veteran", kind: "image" as const, colors: [], image_url: "/crest/image/1", alt: "V" },
  ],
};
const info = {
  name: "Clan",
  icon: "/hub/icon",
  invite_only: false,
  self_tags: ["fps"],
  spoken_languages: ["it"],
  landing: { image: "/hub/landing-image", colors: null },
};

const from = (table: Record<string, unknown>) => async (url: string) => table[url] ?? null;

describe("loadHubCard", () => {
  it("reads the card from /info and /crest", async () => {
    const card = await loadHubCard(`${H}/`, from({ [`${H}/info`]: info, [`${H}/crest`]: crest }));
    expect(card).toMatchObject({
      hubUrl: H,
      iconUrl: `${H}/hub/icon`,
      imageUrl: `${H}/hub/landing-image`,
      memberCount: 120,
      onlineCount: 7,
      languages: ["it"],
      tags: ["fps"],
      way: "join",
    });
    expect(card!.ladder.map((c) => c.level)).toEqual([0, 1]);
    expect(card!.ladder[1].image_url).toBe(`${H}/crest/image/1`);
    expect(card!.disclosures).toEqual([]);
  });

  it("reads the creation time and the tag emoji a hub serves", async () => {
    const card = await loadHubCard(H, from({ [`${H}/info`]: { ...info, created_at: 1_700_000_000, self_tag_emoji: { fps: "🎯" } } }));
    expect(card).toMatchObject({ createdAt: 1_700_000_000, tagEmoji: { fps: "🎯" } });
    const older = await loadHubCard(H, from({ [`${H}/info`]: info }));
    expect(older).toMatchObject({ createdAt: null, tagEmoji: {} });
  });

  it("writes a tag with its emoji and no hash, or the hash alone", () => {
    expect(tagLabel("boardgames", "🎲")).toBe("🎲 boardgames");
    expect(tagLabel("boardgames")).toBe("#boardgames");
  });

  it("names the creation month and year", () => {
    expect(createdMonth(1_700_000_000, "en")).toBe("November 2023");
  });

  it("carries where message content goes, only when the hub advertises it", async () => {
    const disclosing = { ...info, capabilities: ["webhooks.disclosure"], message_disclosures: [{ host: "bot.example", channels: [{ id: "c", name: "meteo" }] }] };
    const card = await loadHubCard(H, from({ [`${H}/info`]: disclosing }));
    expect(card!.disclosures).toEqual([{ host: "bot.example", channels: ["meteo"], privateChannels: 0, allChannels: false }]);
    const older = await loadHubCard(H, from({ [`${H}/info`]: { ...disclosing, capabilities: [] } }));
    expect(older!.disclosures).toEqual([]);
  });

  it("follows the way in: application, invite only, showcase", async () => {
    const closed = { ...info, invite_only: true, capabilities: ["admission.application"] };
    const apply = await loadHubCard(H, from({ [`${H}/info`]: closed, [`${H}/crest`]: crest, [`${H}/application`]: { fields: [] } }));
    expect(apply!.way).toBe("apply");
    const inviteOnly = await loadHubCard(H, from({ [`${H}/info`]: closed, [`${H}/crest`]: crest }));
    expect(inviteOnly!.way).toBeNull();
    const showcase = await loadHubCard(H, from({ [`${H}/info`]: info, [`${H}/crest`]: { ...crest, show_join_button: false } }));
    expect(showcase!.way).toBeNull();
  });

  it("is null when the hub does not answer, and has no ladder without a crest", async () => {
    expect(await loadHubCard(H, from({}))).toBeNull();
    const plain = await loadHubCard(H, from({ [`${H}/info`]: info }));
    expect(plain).toMatchObject({ ladder: [], memberCount: null, way: "join" });
    const small = await loadHubCard(H, from({ [`${H}/info`]: info, [`${H}/crest`]: { ...crest, member_count_approx: 0 } }));
    expect(small!.memberCount).toBeNull();
  });
});
