import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HubRefusedPanel } from "../HubRefusedPanel";

const render = (kind: "invite_required" | "banned" | "other", reason: string) =>
  renderToStaticMarkup(<HubRefusedPanel hubName="Clan" refusal={{ kind, reason }} onRedeemInvite={null} onRemoveHub={() => {}} />);

describe("HubRefusedPanel", () => {
  it("says a refusal it recognises in the reader's language, not the hub's text", () => {
    expect(render("invite_required", "This hub requires an invite code")).not.toContain("This hub requires an invite code");
    expect(render("banned", "User is banned")).not.toContain("User is banned");
  });

  it("echoes the hub only for a refusal it does not know", () => {
    const said = "Something the hub said";
    expect(render("other", said)).not.toEqual(render("invite_required", said));
    expect(render("other", said)).not.toEqual(render("banned", said));
  });
});
