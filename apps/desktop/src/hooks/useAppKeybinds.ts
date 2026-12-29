import { useEffect } from "react";
import { requestComposerEmoji, useShortcuts, type Keybindings } from "@wavvon/ui";
import type { Channel, Hub } from "../types";
import type { useChannelMessages } from "./useChannelMessages";
import type { useDms } from "./useDms";
import type { useVoice } from "./useVoice";

interface AppKeybindsParams {
  bindings: Keybindings;
  hubs: Hub[];
  activeHubId: string | null;
  /** The page of a hub that is away covers the channel open under it. */
  onAwayPage: boolean;
  channels: Channel[];
  view: ReturnType<typeof useDms>["view"];
  voice: ReturnType<typeof useVoice>;
  channelMessages: ReturnType<typeof useChannelMessages>;
  unreadByChannel: Record<string, Record<string, boolean>>;
  contextMenu: { x: number; y: number; channel: Channel } | null;
  setContextMenu: (v: { x: number; y: number; channel: Channel } | null) => void;
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
  setShowSearchBar: (update: (v: boolean) => boolean) => void;
  setShowKeyboardShortcuts: (update: (v: boolean) => boolean) => void;
  openHub: (hubId: string) => void;
  openSettings: () => Promise<void>;
  leaveVoiceChannel: () => void;
}

// What each app shortcut does here; which keys fire it is the user's, from
// the shared table (packages/ui keybinds). Escape is not rebindable: it closes
// the context menu, the palette or the reply, in that order.
export function useAppKeybinds({
  bindings,
  hubs,
  activeHubId,
  onAwayPage,
  channels,
  view,
  voice,
  channelMessages,
  unreadByChannel,
  contextMenu,
  setContextMenu,
  paletteOpen,
  setPaletteOpen,
  setShowSearchBar,
  setShowKeyboardShortcuts,
  openHub,
  openSettings,
  leaveVoiceChannel,
}: AppKeybindsParams) {
  function stepHub(dir: 1 | -1) {
    const idx = hubs.findIndex((h) => h.hub_id === activeHubId);
    if (idx < 0) return;
    const next = hubs[idx + dir];
    if (next) openHub(next.hub_id);
  }

  function stepChannel(dir: 1 | -1) {
    if (view !== "channels" || !activeHubId) return;
    const unreadSet = unreadByChannel[activeHubId] ?? {};
    const unreadChannels = channels.filter((c) => !c.is_category && unreadSet[c.id]);
    if (unreadChannels.length === 0) return;
    const selected = channelMessages.selectedChannel;
    const idx = selected ? unreadChannels.findIndex((c) => c.id === selected.id) : -1;
    const next = dir === 1
      ? (idx >= 0 && idx < unreadChannels.length - 1 ? unreadChannels[idx + 1] : unreadChannels[0])
      : (idx > 0 ? unreadChannels[idx - 1] : unreadChannels[unreadChannels.length - 1]);
    channelMessages.selectChannel(next);
  }

  useShortcuts(bindings, {
    search_everywhere: () => setShowSearchBar((v) => !v),
    palette: () => setPaletteOpen(true),
    cheatsheet: () => setShowKeyboardShortcuts((v) => !v),
    settings: () => { void openSettings(); },
    mute: () => { void voice.toggleSelfMute(); },
    deafen: () => { void voice.toggleSelfDeafen(); },
    voice: () => {
      if (voice.voiceChannelId) {
        leaveVoiceChannel();
      } else if (!onAwayPage && channelMessages.selectedChannel && !channelMessages.selectedChannel.is_category) {
        voice.handleVoiceJoin(channelMessages.selectedChannel);
      }
    },
    hub_prev: () => stepHub(-1),
    hub_next: () => stepHub(1),
    channel_prev: () => stepChannel(-1),
    channel_next: () => stepChannel(1),
    search: () => channelMessages.setSearchOpen(true),
    emoji: () => requestComposerEmoji(),
    composer: () => channelMessages.messageInputRef.current?.focus(),
  });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (contextMenu) { setContextMenu(null); return; }
        if (paletteOpen) { setPaletteOpen(false); return; }
        if (channelMessages.replyTarget) { channelMessages.setReplyTarget(null); return; }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [contextMenu, paletteOpen, channelMessages.replyTarget]);
}
