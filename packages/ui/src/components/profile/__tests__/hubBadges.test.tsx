import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string, o?: { name?: string }) => (o?.name ? `${k}:${o.name}` : k) }),
}));
import { coveredByHubBadge, earnedBadgeKey, hiddenOnHub, programLabel, readHubBadges, sameIds, toggleId, withProgramNames } from "../hubBadges";
import type { Hub, MyCertification } from "../../../types";
import { blankDraft, fromExternal, sameDraft } from "../profileDraft";
import { ProfileBadges, type CardHubBadge } from "../ProfileBadges";
import { MemberBadgeChip } from "../../users/MemberBadgeChip";

describe("readHubBadges", () => {
  it("reads the hidden flags of the holder's own read as the hub's list", () => {
    const r = readHubBadges(
      [{ id: "b2", label: "Veteran", hidden: true }, { id: "b1", label: "Early" }, { id: "b0", label: "Pilot", hidden: true }],
      true,
    );
    expect(r.hidden_badges).toEqual(["b0", "b2"]);
    expect(r.badges.map((b) => b.label)).toEqual(["Veteran", "Early", "Pilot"]);
  });

  it("holds no list for a hub without badges.hide", () => {
    expect(readHubBadges([{ id: "b1", label: "Early", hidden: true }], false).hidden_badges).toEqual([]);
  });

  it("keeps a bare label from an older hub, with no id to hide", () => {
    expect(readHubBadges(["Early"], true)).toEqual({ badges: [{ id: "", label: "Early" }], hidden_badges: [] });
  });
});

describe("the hidden list", () => {
  it("toggles an id in and out, sorted", () => {
    expect(toggleId(["b2"], "b1")).toEqual(["b1", "b2"]);
    expect(toggleId(["b1", "b2"], "b1")).toEqual(["b2"]);
  });

  // The shared card keeps one list for every hub; each hub is sent only the
  // ids of its own badges.
  it("narrows the shared card's list to one hub's badges", () => {
    expect(hiddenOnHub(["x1", "b1", "y9"], [{ id: "b1", label: "Early" }, { id: "b2", label: "Veteran" }])).toEqual(["b1"]);
    expect(hiddenOnHub(["b1"], [])).toEqual([]);
  });

  it("compares lists as sets", () => {
    expect(sameIds(["b2", "b1"], ["b1", "b2"])).toBe(true);
    expect(sameIds(["b1"], [])).toBe(false);
  });

  it("is part of the draft: a changed list makes the card dirty", () => {
    const base = blankDraft();
    expect(sameDraft(base, { ...base, hidden_badges: ["b1"] })).toBe(false);
    const read = fromExternal({ ...profileFields(), hidden_badges: ["b2", "b1"] });
    expect(read.hidden_badges).toEqual(["b1", "b2"]);
    expect(fromExternal(profileFields()).hidden_badges).toEqual([]);
  });
});

describe("ProfileBadges hub badges", () => {
  const badges: CardHubBadge[] = [
    { id: "b1", text: "Early · Orbita 9", hideable: true },
    { id: "b2", text: "Veteran · Tavola Rotonda", hideable: false },
  ];
  const render = (clean: boolean, hubHidden: string[]) =>
    renderToStaticMarkup(
      <ProfileBadges
        label="Badge"
        publicKey={null}
        listCertifications={async () => []}
        hubs={[]}
        hidden={new Set()}
        onToggle={() => {}}
        hubBadges={badges}
        hubHidden={hubHidden}
        onToggleHubBadge={() => {}}
        clean={clean}
      />,
    );

  it("gives an eye only to a badge its hub can hide, and marks a hidden one", () => {
    const html = render(false, ["b1"]);
    expect(html.match(/class="pc-eye"/g)).toHaveLength(1);
    expect(html).toContain('class="pc-badge hidden">Early · Orbita 9');
    expect(html).toContain('class="pc-badge">Veteran · Tavola Rotonda');
  });

  it("leaves a hidden badge out of the clean preview, as others see the card", () => {
    const html = render(true, ["b1"]);
    expect(html).not.toContain("Early");
    expect(html).toContain("Veteran");
  });
});

describe("earned badges (badges.earned)", () => {
  it("carries the icon and the program key of a catalogue award", () => {
    const r = readHubBadges([{ id: "b1", label: "Champion", icon: "🏆", program_pubkey: "abcdef0123456789" }, { id: "b2", label: "Early" }], true);
    expect(r.badges[0]).toMatchObject({ icon: "🏆", program_pubkey: "abcdef0123456789" });
    expect(r.badges[1].icon).toBeUndefined();
    expect(r.badges[1].program_pubkey).toBeUndefined();
  });

  it("names a program badge after the program, asking the hub only when there is one", async () => {
    let asked = 0;
    const listApps = async () => { asked++; return [{ pubkey: "p1", name: "TourneyBot" }]; };
    expect(await withProgramNames([{ program_pubkey: undefined }], listApps)).toHaveLength(1);
    expect(asked).toBe(0);
    const named = await withProgramNames([{ program_pubkey: "p1" }, { program_pubkey: "p2" }], listApps);
    expect(named.map(programLabel)).toEqual(["TourneyBot", "p2"]);
    expect(programLabel({})).toBeNull();
  });

  it("keeps the program key when the hub's program list cannot be read", async () => {
    const named = await withProgramNames([{ program_pubkey: "0123456789abcdef" }], async () => { throw new Error("503"); });
    expect(programLabel(named[0])).toBe("01234567");
  });

  const hubs = [{ hub_id: "hubA", hub_url: "https://a.example", hub_name: "Orbita 9" }] as Hub[];
  const cert = (label: string, issuer = "hubA") =>
    ({ payload: { label, issuer_pubkey: issuer, issuer_url: issuer === "hubA" ? "https://a.example" : "https://b.example" }, signature: label }) as unknown as MyCertification;

  it("shows an award once: its certificate gives way to the same badge of that hub", () => {
    const earned = new Set([earnedBadgeKey("hubA", "Veteran")]);
    expect(coveredByHubBadge(cert("Veteran"), hubs, earned)).toBe(true);
    expect(coveredByHubBadge(cert("Pilot"), hubs, earned)).toBe(false);
    expect(coveredByHubBadge(cert("Veteran", "hubB"), hubs, earned)).toBe(false);
  });

  it("marks a program badge with the program's name on the card", () => {
    const html = renderToStaticMarkup(
      <ProfileBadges
        label="Badge"
        publicKey={null}
        listCertifications={async () => []}
        hubs={[]}
        hidden={new Set()}
        onToggle={() => {}}
        hubBadges={[{ id: "b1", text: "🏆 Champion · Orbita 9", hideable: true, program: "TourneyBot" }]}
        hubHidden={[]}
        onToggleHubBadge={() => {}}
        clean={false}
      />,
    );
    expect(html).toContain("🏆 Champion · Orbita 9");
    expect(html).toContain("user.profile.badge_program:TourneyBot");
    expect(html.match(/class="pc-eye"/g)).toHaveLength(1);
  });
});

describe("a badge on another member's card", () => {
  it("shows its icon, and the program that gives it out", () => {
    const html = renderToStaticMarkup(<MemberBadgeChip badge={{ id: "b1", label: "Champion", icon: "🏆", program_pubkey: "p1", program_name: "TourneyBot" }} />);
    expect(html).toContain("<span>🏆</span> Champion");
    expect(html).toContain("user.profile.badge_program:TourneyBot");
  });

  it("marks nothing on a hub's own badge", () => {
    const html = renderToStaticMarkup(<MemberBadgeChip badge={{ id: "b2", label: "Early" }} />);
    expect(html).not.toContain("badge_program");
    expect(html).not.toContain("<span></span>");
  });
});

function profileFields() {
  return {
    display_name: "luna",
    avatar: null,
    bio: null,
    pronouns: null,
    status_message: null,
    activities: null,
    accent_color: null,
    name_color: null,
    cover: null,
    favorite_hubs: [],
    show_hubs: false,
    birthday: null,
  };
}
