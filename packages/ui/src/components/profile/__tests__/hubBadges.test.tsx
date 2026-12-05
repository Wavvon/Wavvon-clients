import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { hiddenOnHub, readHubBadges, sameIds, toggleId } from "../hubBadges";
import { blankDraft, fromExternal, sameDraft } from "../profileDraft";
import { ProfileBadges, type CardHubBadge } from "../ProfileBadges";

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
