import type { WornCrest } from "../types";
import type { components } from "@wavvon/sdk";
import { crestLook } from "./crest";
import { dataOrNull, publicHub, tryHubInfo } from "./publicHub";
import { readDisclosures, type MessageDisclosure } from "./messageDisclosure";

/** What the hub card shows, read from the hub's public `/info` and `/crest`. */
export interface HubCardData {
  hubUrl: string;
  name: string;
  description?: string | null;
  iconUrl?: string | null;
  imageUrl?: string | null;
  colors?: [string, string] | null;
  memberCount?: number | null;
  onlineCount?: number | null;
  languages: string[];
  tags: string[];
  /** An emoji per self-tag, from a hub with `hub.tagemoji`. */
  tagEmoji?: Record<string, string>;
  /** Unix seconds, from a hub with `hub.createdat`. */
  createdAt?: number | null;
  /** Every level of the crest, level 0 first; empty when it gives none. */
  ladder: WornCrest[];
  /** How a stranger gets in; null when the button is off or only an invite works. */
  way: "join" | "apply" | null;
  /** Where outgoing webhooks send message content; empty on a hub that does not say. */
  disclosures: MessageDisclosure[];
}

interface Info {
  name?: string;
  description?: string | null;
  icon?: string | null;
  invite_only?: boolean;
  capabilities?: string[];
  self_tags?: string[];
  self_tag_emoji?: Record<string, string>;
  created_at?: number;
  spoken_languages?: string[];
  landing?: { image?: string | null; colors?: string[] | null } | null;
}

type PublicCrest = components["schemas"]["Crest"];

const trim = (url: string) => url.replace(/\/+$/, "");
const absolute = (base: string, path?: string | null) =>
  !path ? null : /^(https?:|data:)/.test(path) ? path : base + path;

/** Reads the card from the hub itself; null when it does not answer. */
export async function loadHubCard(hubUrl: string): Promise<HubCardData | null> {
  const base = trim(hubUrl);
  const hub = publicHub(base);
  const [info, crest] = await Promise.all([
    tryHubInfo(base) as Promise<Info | null>,
    dataOrNull(() => hub.GET("/crest")) as Promise<PublicCrest | null>,
  ]);
  if (!info?.name) return null;
  const takesApplication =
    !!info.invite_only &&
    !!info.capabilities?.includes("admission.application") &&
    (await dataOrNull(() => hub.GET("/application"))) !== null;
  const showJoin = crest?.show_join_button ?? true;
  const colors = info.landing?.colors;
  return {
    hubUrl: base,
    name: info.name,
    description: info.description,
    iconUrl: absolute(base, info.icon),
    imageUrl: absolute(base, info.landing?.image),
    colors: colors?.length === 2 ? [colors[0], colors[1]] : null,
    // Rounded down to ten, so 0 says only "fewer than ten".
    memberCount: crest?.member_count_approx || null,
    onlineCount: crest?.online_count ?? null,
    languages: info.spoken_languages ?? [],
    tags: info.self_tags ?? [],
    tagEmoji: info.self_tag_emoji ?? {},
    createdAt: info.created_at ?? null,
    ladder: crest?.enabled
      ? crest.levels
          .map((l) => crestLook(base, crest, l.level))
          .filter((c): c is WornCrest => c !== null)
      : [],
    disclosures: readDisclosures(info) ?? [],
    way: !showJoin ? null : !info.invite_only ? "join" : takesApplication ? "apply" : null,
  };
}

/** A language code as a name in the reader's language, or the code itself. */
export function languageName(code: string, uiLanguage: string): string {
  try {
    return new Intl.DisplayNames([uiLanguage], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** A hub's creation time as month and year in the reader's language. */
export function createdMonth(unixSeconds: number, uiLanguage: string): string {
  return new Intl.DateTimeFormat(uiLanguage, { month: "long", year: "numeric" }).format(new Date(unixSeconds * 1000));
}

/** A self-tag as the card writes it: its emoji and the word, or the word after a hash. */
export function tagLabel(tag: string, emoji?: string): string {
  return emoji ? `${emoji} ${tag}` : `#${tag}`;
}
