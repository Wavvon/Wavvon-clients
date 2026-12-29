import { useEffect, useMemo, useState } from "react";
import type { HubEmoji, User } from "../types";

/** An emoji of another hub in the alliance, as its hub lists it. */
export type AllianceEmoji = HubEmoji & { hub_public_key: string };

/** What `:name:` stands for in what `sender` wrote. */
export type EmojisOf = (sender: string) => Map<string, HubEmoji>;

/** The custom emojis a message is read with: those of the hub its author is a
 *  member of, then ours, then those of the other hubs in the alliance. */
export function useMessageEmojis({ activeHubId, channelId, allianceId, members, loadHubEmojis, loadAllianceEmojis }: {
  activeHubId: string | null;
  channelId: string | null;
  /** The alliance the open channel is shared in. */
  allianceId: string | null;
  members: User[] | null | undefined;
  loadHubEmojis: () => Promise<HubEmoji[]>;
  loadAllianceEmojis: (allianceId: string) => Promise<AllianceEmoji[]>;
}): EmojisOf {
  const [own, setOwn] = useState<HubEmoji[]>([]);
  const [allies, setAllies] = useState<{ id: string; list: AllianceEmoji[] } | null>(null);
  useEffect(() => {
    if (!activeHubId) return;
    loadHubEmojis().then(setOwn).catch(() => setOwn([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeHubId]);
  // Asked again when a hub is back, whose people are online then.
  const hubsUp = [...new Set((members ?? []).filter((m) => m.online).map((m) => m.hub_public_key))].sort().join();
  useEffect(() => {
    if (!allianceId) return;
    let live = true;
    loadAllianceEmojis(allianceId)
      .then((list) => { if (live) setAllies({ id: allianceId, list }); })
      .catch((e) => console.warn("[alliances] could not list the emojis of the allies:", e));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allianceId, activeHubId, channelId, hubsUp]);

  return useMemo(() => {
    const theirs = allies && allies.id === allianceId ? allies.list : [];
    const byName = (...lists: HubEmoji[][]) => new Map(lists.flat().map((e) => [e.name, e]));
    const common = byName([...theirs].reverse(), own);
    const hubs = new Map([...new Set(theirs.map((e) => e.hub_public_key))]
      .map((hub) => [hub, byName([...common.values()], theirs.filter((e) => e.hub_public_key === hub))]));
    const homes = new Map((theirs.length ? members ?? [] : []).map((m) => [m.public_key, m.hub_public_key]));
    return (sender) => hubs.get(homes.get(sender) ?? "") ?? common;
  }, [own, allies, allianceId, members]);
}
