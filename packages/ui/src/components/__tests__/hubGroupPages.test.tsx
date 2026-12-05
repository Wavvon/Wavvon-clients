import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { landingBackdrop } from "../layout/OnboardingFrame";
import { widgetEmbedCode, directoryHubPage } from "../admin/HubVisibilityPage";
import { inviteLimitText, usableInvites } from "../admin/InvitePicker";
import { HubBehaviourPage } from "../admin/HubBehaviourPage";
import { HubCardPage } from "../admin/HubCardPage";
import type { InviteInfo } from "../../types";

const t = (k: string, o?: Record<string, unknown>) => (o ? `${k}:${JSON.stringify(o)}` : k);

describe("landingBackdrop", () => {
  it("prefers the image over the colours", () => {
    expect(landingBackdrop("https://hub/img", ["#000000", "#ffffff"])).toEqual({ backgroundImage: 'url("https://hub/img")' });
  });

  it("falls back to the two colours", () => {
    expect(landingBackdrop(null, ["#112233", "#445566"])).toEqual({
      backgroundImage: "linear-gradient(135deg, #112233, #445566)",
    });
  });

  it("paints nothing when neither is set", () => {
    expect(landingBackdrop(null, null)).toBeUndefined();
  });
});

describe("widgetEmbedCode", () => {
  it("frames the hub's /widget page whatever the trailing slash", () => {
    expect(widgetEmbedCode("https://hub.example/")).toContain('src="https://hub.example/widget"');
    expect(widgetEmbedCode("https://hub.example/hub/x")).toContain('src="https://hub.example/hub/x/widget"');
  });
});

describe("directoryHubPage", () => {
  it("is the directory's page for the hub's key", () => {
    expect(directoryHubPage("https://dir.example/", "ab12")).toBe("https://dir.example/hubs/ab12");
  });
});

const invite = (over: Partial<InviteInfo>): InviteInfo => ({
  code: "x", created_by: "", max_uses: null, uses: 0, expires_at: null, created_at: 0, grant_role_id: null, bound_pubkey: null, ...over,
});

describe("the invite picker", () => {
  const now = 1_000_000;

  it("says how long each link lasts", () => {
    expect(inviteLimitText(invite({}), t, now)).toBe("hub.admin.visibility.invite_unlimited");
    expect(inviteLimitText(invite({ expires_at: now + 6 * 86400 }), t, now)).toBe('hub.admin.visibility.invite_expires_days:{"count":6}');
    expect(inviteLimitText(invite({ expires_at: now + 2 * 3600 }), t, now)).toBe('hub.admin.visibility.invite_expires_hours:{"count":2}');
    expect(inviteLimitText(invite({ max_uses: 5, uses: 2 }), t, now)).toBe('hub.admin.visibility.invite_uses_left:{"count":3}');
  });

  it("offers only links a stranger could still use", () => {
    const list = [
      invite({ code: "ok" }),
      invite({ code: "bound", bound_pubkey: "pk" }),
      invite({ code: "expired", expires_at: now - 1 }),
      invite({ code: "used", max_uses: 1, uses: 1 }),
    ];
    expect(usableInvites(list, now).map((i) => i.code)).toEqual(["ok"]);
  });
});

describe("HubBehaviourPage", () => {
  const html = renderToStaticMarkup(
    <HubBehaviourPage
      channels={[]}
      timezone="Europe/Rome"
      onTimezoneChange={() => {}}
      birthdaysEnabled
      onBirthdaysEnabledChange={() => {}}
      nameColorMode="role_over_user"
      onNameColorModeChange={() => {}}
      afkChannelId=""
      onAfkChannelIdChange={() => {}}
      afkTimeoutSecs={600}
      onAfkTimeoutSecsChange={() => {}}
      maxChannelDepth={3}
      onMaxChannelDepthChange={() => {}}
      farewellLabel="Ci dispiace vederti andare: la porta resta aperta."
      onFarewellLabelChange={() => {}}
    />,
  );

  it("draws the three cards in the design's order", () => {
    const order = ["hub.admin.behaviour.general", "hub.admin.behaviour.timezone", "hub.admin.behaviour.birthdays", "hub.admin.behaviour.name_colors",
      "hub.admin.behaviour.channels", "hub.admin.behaviour.afk_channel", "hub.admin.behaviour.max_depth",
      "hub.admin.behaviour.farewell_section", "hub.admin.behaviour.farewell"];
    const at = order.map((k) => html.indexOf(`>${k}<`));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});

describe("HubCardPage", () => {
  const html = renderToStaticMarkup(
    <HubCardPage
      name="Orbita 9"
      description="Simulatori di volo"
      icon=""
      onNameChange={() => {}}
      onDescriptionChange={() => {}}
      onIconChange={() => {}}
      actions={{ load: () => new Promise<never>(() => {}), saveImage: async () => {}, saveColors: async () => {}, saveLanguages: async () => {} }}
      tagsActions={{ getDiscoveryTags: () => new Promise<never>(() => {}), setDiscoveryTags: async () => {} }}
      crest={{ get: () => new Promise<never>(() => {}), save: async () => {} }}
      onOpenCrest={() => {}}
    />,
  );

  it("edits name and description on the card itself", () => {
    expect(html).toContain('value="Orbita 9"');
    expect(html).toContain("Simulatori di volo</textarea>");
    expect(html).toContain("hub.admin.card.change_background");
    expect(html).toContain("hub.admin.card.change_icon");
    expect(html).toContain("hub.admin.card.add_tag");
  });

  it("has the button menu, the adult switch and the crest link under the card", () => {
    const at = ["hce-card", "hub.admin.card.button", "hub.admin.card.adult", "hub.admin.card.crest_link"].map((k) => html.indexOf(k));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});
