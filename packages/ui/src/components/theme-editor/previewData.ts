import type { Channel } from "@wavvon/core";
import type { Hub, HubEvent, User, VoiceParticipant } from "../../types";
import type { MemberActivity } from "../../utils/memberActivity";

const channel = (id: string, name: string, over: Partial<Channel> = {}): Channel => ({
  id, name, created_by: "sample", parent_id: null, is_category: false, channel_type: "text", display_order: 0,
  description: null, icon: null, color: null, custom_icon_svg: null, created_at: 0, ...over,
});

export const SAMPLE_CHANNELS: Channel[] = [
  channel("cat-text", "", { is_category: true, channel_type: undefined }),
  channel("general", "generale", { parent_id: "cat-text", description: "voli, meteo e chiacchiere" }),
  channel("weather", "meteo", { parent_id: "cat-text" }),
  channel("events", "eventi", { parent_id: "cat-text" }),
  channel("cat-voice", "", { is_category: true, channel_type: undefined }),
  channel("hangar", "Hangar", { parent_id: "cat-voice", channel_type: "voice" }),
];

export const SAMPLE_PEOPLE: User[] = [
  { public_key: "pk-luna", display_name: "lunaverde", avatar: null, online: true, group_role: null, name_color: "#9b7bf0" },
  { public_key: "pk-sky", display_name: "sky.ale", avatar: null, online: true, group_role: null, name_color: null },
  { public_key: "pk-bear", display_name: "orsetto", avatar: null, online: true, status: "away", group_role: null, name_color: null },
  { public_key: "pk-pilot", display_name: "pilota_k", avatar: null, online: false, group_role: null, name_color: null },
  { public_key: "pk-bot", display_name: "meteo.bot", avatar: null, online: false, group_role: null, name_color: null },
];

export const SAMPLE_VOICE: VoiceParticipant[] = [
  { public_key: "pk-luna", display_name: "lunaverde" },
  { public_key: "pk-sky", display_name: "sky.ale" },
];

export const SAMPLE_ACTIVITY = new Map<string, MemberActivity>([["pk-luna", { kind: "voice", channel: "Hangar" }]]);

export const SAMPLE_HUBS: Hub[] = [
  { hub_id: "hub-orbit", hub_name: "Orbita 9", hub_url: "https://orbita.example", hub_icon: null, is_active: true },
  { hub_id: "hub-green", hub_name: "Serra", hub_url: "https://serra.example", hub_icon: null, is_active: false },
  { hub_id: "hub-red", hub_name: "Fucina", hub_url: "https://fucina.example", hub_icon: null, is_active: false },
  { hub_id: "hub-violet", hub_name: "Archivio", hub_url: "https://archivio.example", hub_icon: null, is_active: false },
];

export const SAMPLE_EVENT: HubEvent = {
  id: "sample-event",
  title: "",
  description: null,
  location: null,
  starts_at: Math.floor(new Date("2030-06-01T21:00:00").getTime() / 1000),
  ends_at: null,
  created_at: 0,
  rsvp_counts: { going: 6, maybe: 0, not_going: 0 },
  my_rsvp: "going",
  slots: [],
  reminder_minutes: null,
  reminder_sent_at: null,
  hub_wide: false,
  propagate_to_children: false,
};
