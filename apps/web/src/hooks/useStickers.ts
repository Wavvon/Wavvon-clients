import { useEffect, useMemo, useState } from "react";
import { withSaved, withoutSaved, type StickerActions, type StickerCollectionState } from "@wavvon/ui";
import type { SavedSticker } from "@wavvon/sdk";
import type { Hub } from "@shared/types";
import { getStickerCollection, subscribeStickerCollection } from "../utils/prefsSync";
import {
  addCopyToStickerPack,
  ensureChannelSticker,
  holdSticker,
  listStickerPacks,
} from "../platform/commands/stickers";

function useStickerCollection(): StickerCollectionState {
  const [api, setApi] = useState(getStickerCollection);
  const [stickers, setStickers] = useState<SavedSticker[]>(() => getStickerCollection()?.get() ?? []);

  useEffect(() => {
    const sync = () => {
      const a = getStickerCollection();
      setApi(a);
      setStickers(a?.get() ?? []);
    };
    sync();
    return subscribeStickerCollection(sync);
  }, []);

  return useMemo(() => ({
    stickers,
    editable: api !== null,
    status: "ready" as const,
    save: async (entry) => { await api?.mutate((l) => withSaved(l, entry)); },
    remove: async (sha) => { await api?.mutate((l) => withoutSaved(l, sha)); },
  }), [api, stickers]);
}

interface Args {
  hub: Hub | undefined;
  joinedHubs: Hub[];
  supported: boolean;
  canManagePacks: boolean;
  canUseExternal: boolean;
  /** The hub advertises `stickers.hold`. */
  canHold: boolean;
  sendSticker: (channelId: string, stickerId: string) => Promise<void>;
}

/** Undefined where the hub does not advertise `stickers`, which hides every
 *  sticker control in the shared UI. */
export function useStickers({ hub, joinedHubs, supported, canManagePacks, canUseExternal, canHold, sendSticker }: Args): StickerActions | undefined {
  const collection = useStickerCollection();
  return useMemo(() => {
    if (!supported || !hub) return undefined;
    return {
      hubUrl: hub.hub_url,
      hubName: hub.hub_name,
      joinedHubUrls: joinedHubs.map((h) => h.hub_url),
      listPacks: listStickerPacks,
      sendPackSticker: (channelId, s) => sendSticker(channelId, s.id),
      sendSavedSticker: async (channelId, entry) => {
        const s = await ensureChannelSticker(channelId, entry);
        await sendSticker(channelId, s.id);
      },
      addToPack: async (packId, sha256) => { await addCopyToStickerPack(packId, sha256); },
      hold: canHold ? holdSticker : undefined,
      collection,
      canManagePacks,
      canUseExternal,
    };
  }, [supported, hub, joinedHubs, collection, canManagePacks, canUseExternal, canHold, sendSticker]);
}
