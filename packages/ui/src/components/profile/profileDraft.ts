import type { FavoriteHub, ProfileDraftFields } from "../../types";
import { normalizeIds, sameIds } from "./hubBadges";

export const DEFAULT_CONTEXT = "__default__";

export interface Draft {
  display_name: string;
  avatar: string | null;
  bio: string;
  pronouns: string;
  status_message: string;
  activities: string;
  accent_color: string | null;
  name_color: string | null;
  cover: string | null;
  favorite_hubs: FavoriteHub[];
  show_hubs: boolean;
  /** MM-DD, or "" for unset. Never a year. */
  birthday: string;
  /** Hub badge ids hidden from other members, sorted. */
  hidden_badges: string[];
}

// Text fields are always strings here so inputs stay controlled; the wire and
// storage shapes use null for "unset". Converted at the boundary.
export function fromExternal(p: Omit<ProfileDraftFields, "display_name"> & { display_name: string | null }): Draft {
  return {
    display_name: p.display_name ?? "",
    avatar: p.avatar,
    bio: p.bio ?? "",
    pronouns: p.pronouns ?? "",
    status_message: p.status_message ?? "",
    activities: p.activities ?? "",
    accent_color: p.accent_color,
    name_color: p.name_color,
    cover: p.cover,
    favorite_hubs: p.favorite_hubs,
    show_hubs: p.show_hubs,
    birthday: p.birthday ?? "",
    hidden_badges: normalizeIds(p.hidden_badges ?? []),
  };
}

export function blankDraft(): Draft {
  return {
    display_name: "",
    avatar: null,
    bio: "",
    pronouns: "",
    status_message: "",
    activities: "",
    accent_color: null,
    name_color: null,
    cover: null,
    favorite_hubs: [],
    show_hubs: false,
    birthday: "",
    hidden_badges: [],
  };
}

export const sameDraft = (a: Draft, b: Draft) =>
  a.display_name === b.display_name &&
  a.avatar === b.avatar &&
  a.bio === b.bio &&
  a.pronouns === b.pronouns &&
  a.status_message === b.status_message &&
  a.activities === b.activities &&
  a.accent_color === b.accent_color &&
  a.name_color === b.name_color &&
  a.cover === b.cover &&
  a.show_hubs === b.show_hubs &&
  a.birthday === b.birthday &&
  sameIds(a.hidden_badges, b.hidden_badges) &&
  JSON.stringify(a.favorite_hubs) === JSON.stringify(b.favorite_hubs);

export const trimToNull = (s: string) => {
  const v = s.trim();
  return v ? v : null;
};
