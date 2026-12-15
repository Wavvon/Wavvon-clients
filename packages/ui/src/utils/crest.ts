import type { WornCrest } from "../types";

/** The hub sends its cached crest image as a path on itself; an `<img>`
 *  needs it absolute. */
export function absoluteCrest<T extends { crest?: WornCrest | null }>(item: T, hubUrl: string): T {
  const url = item.crest?.image_url;
  if (!item.crest || !url || /^https?:\/\//.test(url)) return item;
  return { ...item, crest: { ...item.crest, image_url: hubUrl.replace(/\/+$/, "") + url } };
}

const HEX = /^#[0-9a-f]{6}$/i;

/** One colour fills, two make a gradient; anything that is not #rrggbb is dropped. */
export function crestBackground(colors: string[]): string | undefined {
  const ok = colors.filter((c) => HEX.test(c)).slice(0, 2);
  if (ok.length === 0) return undefined;
  return ok.length === 1 ? ok[0] : `linear-gradient(135deg, ${ok[0]}, ${ok[1]})`;
}

/** The synced-settings key holding the hub whose crest to wear; "" is none. */
export const CREST_CHOICE_KEY = "wavvon.crest";

interface CrestLevel {
  level: number;
  name: string;
  kind: "editor" | "image";
  icon?: string | null;
  text?: string | null;
  colors: string[];
  image_url?: string | null;
  alt?: string | null;
}

export interface CrestDefinition {
  enabled: boolean;
  hub_name: string;
  levels: CrestLevel[];
}

/** A public JSON read; null for a 404 or a failure, which here mean the same
 *  thing: that hub offers no crest to show. */
export type GetJson = (url: string) => Promise<unknown | null>;

const trim = (url: string) => url.replace(/\/+$/, "");

/** The look of `level` on a hub's crest, drawn from the hub itself. */
export function crestLook(hubUrl: string, def: CrestDefinition, level: number): WornCrest | null {
  if (!def.enabled) return null;
  const look = def.levels.find((l) => l.level === level) ?? def.levels.find((l) => l.level === 0);
  if (!look) return null;
  return {
    hub_url: trim(hubUrl),
    hub_name: def.hub_name,
    level,
    level_name: look.name,
    kind: look.kind,
    icon: look.icon ?? undefined,
    text: look.text ?? undefined,
    colors: look.colors,
    image_url: look.kind === "image" && look.image_url ? trim(hubUrl) + look.image_url : undefined,
    alt: look.alt ?? undefined,
    verified: true,
  };
}

/** The crests `memberKey` could wear: one per hub that gives one and says it
 *  holds a level there. */
export async function loadCrestOptions(hubUrls: string[], memberKey: string, getJson: GetJson): Promise<WornCrest[]> {
  const found = await Promise.all(
    hubUrls.map(async (url) => {
      const [def, held] = await Promise.all([
        getJson(`${trim(url)}/crest`) as Promise<CrestDefinition | null>,
        getJson(`${trim(url)}/crest/${memberKey}`) as Promise<{ level: number } | null>,
      ]);
      return def && held ? crestLook(url, def, held.level) : null;
    }),
  );
  return found.filter((c): c is WornCrest => c !== null);
}

type PatchMe = (hubUrl: string, body: { crest_hub_url: string }) => Promise<void>;

/** Tells each hub that shows crests which one to wear. A refusal on one hub
 *  (that hub no longer says you hold it) leaves the others alone. */
export async function applyCrestChoice(
  hubUrls: string[],
  choice: string,
  getJson: GetJson,
  patchMe: PatchMe,
): Promise<void> {
  await Promise.all(
    hubUrls.map(async (url) => {
      const info = (await getJson(`${trim(url)}/info`)) as { capabilities?: string[] } | null;
      if (!info?.capabilities?.includes("hub.crest")) return;
      await patchMe(url, { crest_hub_url: choice }).catch(() => {});
    }),
  );
}
