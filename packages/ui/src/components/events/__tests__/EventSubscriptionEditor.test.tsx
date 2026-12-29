import { describe, expect, it } from "vitest";
import { WEBHOOK_EVENT_TYPES, eventSubscriptionsAreValid, isWebhookEventType } from "../EventSubscriptionEditor";

const HUB_EVENT_TYPES = [
  "channel.created", "channel.deleted", "channel.permission_overwrite.cleared", "channel.permission_overwrite.set",
  "forum.post_deleted_by_visitor", "forum.reply_deleted_by_visitor", "hub.lockdown", "hub.updated", "invite.created",
  "member.banned", "member.kicked", "member.unbanned", "message.deleted_by_moderator", "message.deleted_by_visitor",
  "role.appearance_updated", "role.assigned", "role.unassigned", "role_category.created", "role_category.deleted",
  "role_category.updated", "voice.kicked",
  "member.joined", "member.left", "message.created", "message.mention", "raid.suspected",
  "soundboard.clip_deleted", "soundboard.clip_updated", "soundboard.clip_uploaded", "voice.joined", "voice.left",
];

describe("webhook event types", () => {
  it("offers exactly the types the hub accepts", () => {
    expect([...WEBHOOK_EVENT_TYPES].sort()).toEqual([...HUB_EVENT_TYPES].sort());
  });

  it("rejects a type the hub does not have", () => {
    expect(isWebhookEventType("message.edited")).toBe(false);
    expect(isWebhookEventType("message.mention")).toBe(true);
  });

  it("requires channels for message events except message.mention", () => {
    expect(eventSubscriptionsAreValid([{ event: "message.mention" }])).toBe(true);
    expect(eventSubscriptionsAreValid([{ event: "message.created", channels: [] }])).toBe(false);
    expect(eventSubscriptionsAreValid([{ event: "message.created", channels: ["c"] }])).toBe(true);
  });
});
