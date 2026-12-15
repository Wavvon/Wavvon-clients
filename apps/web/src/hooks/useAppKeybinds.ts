import { useEffect } from "react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { Channel, Hub } from "@shared/types";
import { requestComposerEmoji, useShortcuts, type Keybindings } from "@wavvon/ui";

export interface UseAppKeybindsParams {
  bindings: Keybindings;
  hubs: Hub[];
  channels: Channel[];
  selectedChannel: Channel | null;
  messageInputRef: RefObject<HTMLInputElement | null>;
  unreadByChannel: Record<string, Record<string, boolean>>;
  activeHubIdRef: RefObject<string | null>;
  /** A full switch (session, selection, data), as the hub rail does. */
  switchHub: (hubId: string) => void | Promise<void>;
  handleSelectChannel: (ch: Channel) => void | Promise<void>;
  showKeyboardShortcuts: boolean;
  setShowKeyboardShortcuts: Dispatch<SetStateAction<boolean>>;
  setShowSettings: Dispatch<SetStateAction<boolean>>;
  showAddHub: boolean;
  setShowAddHub: Dispatch<SetStateAction<boolean>>;
  showQuickInvite: boolean;
  setShowQuickInvite: Dispatch<SetStateAction<boolean>>;
  showSearchBar: boolean;
  setShowSearchBar: Dispatch<SetStateAction<boolean>>;
  searchOpen: boolean;
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
  paletteOpen: boolean;
  setPaletteOpen: Dispatch<SetStateAction<boolean>>;
  /** In a voice channel now (or joining one). */
  inVoice: () => boolean;
  toggleMute: () => void;
  toggleDeafen: () => void;
  joinVoice: (channelId: string) => void;
  leaveVoice: () => void;
}

// What each app shortcut does here; which keys fire it is the user's, from
// the shared table (packages/ui keybinds). Escape is not rebindable: it closes
// whatever overlay is topmost.
export function useAppKeybinds({
  bindings,
  hubs, channels, selectedChannel, messageInputRef, unreadByChannel, activeHubIdRef,
  switchHub, handleSelectChannel,
  showKeyboardShortcuts, setShowKeyboardShortcuts,
  setShowSettings,
  showAddHub, setShowAddHub,
  showQuickInvite, setShowQuickInvite,
  showSearchBar, setShowSearchBar,
  searchOpen, setSearchOpen,
  paletteOpen, setPaletteOpen,
  inVoice, toggleMute, toggleDeafen, joinVoice, leaveVoice,
}: UseAppKeybindsParams) {
  function stepChannel(dir: 1 | -1) {
    const hubId = activeHubIdRef.current;
    const unreadSet = hubId ? (unreadByChannel[hubId] ?? {}) : {};
    const visibleChannels = channels.filter((c) => !c.is_category);
    const unreadChannels = visibleChannels.filter((c) => unreadSet[c.id]);
    const pool = unreadChannels.length > 0 ? unreadChannels : visibleChannels;
    const idx = pool.findIndex((c) => c.id === selectedChannel?.id);
    const next = dir === 1
      ? pool[(idx + 1) % pool.length]
      : pool[(idx - 1 + pool.length) % pool.length];
    if (next) void handleSelectChannel(next);
  }

  function stepHub(dir: 1 | -1) {
    const idx = hubs.findIndex((h) => h.hub_id === activeHubIdRef.current);
    const next = hubs[idx + dir];
    if (next) void switchHub(next.hub_id);
  }

  useShortcuts(bindings, {
    cheatsheet: () => setShowKeyboardShortcuts((v) => !v),
    settings: () => setShowSettings(true),
    search_everywhere: () => setShowSearchBar((v) => !v),
    palette: () => setPaletteOpen(true),
    mute: () => toggleMute(),
    deafen: () => toggleDeafen(),
    voice: () => {
      if (inVoice()) leaveVoice();
      else if (selectedChannel && !selectedChannel.is_category) joinVoice(selectedChannel.id);
    },
    search: () => setSearchOpen((v) => !v),
    emoji: () => requestComposerEmoji(),
    composer: () => messageInputRef.current?.focus(),
    hub_prev: () => stepHub(-1),
    hub_next: () => stepHub(1),
    channel_prev: () => stepChannel(-1),
    channel_next: () => stepChannel(1),
  });

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable;
      if (e.key === "Escape" && !inInput) {
        if (showKeyboardShortcuts) { setShowKeyboardShortcuts(false); return; }
        if (paletteOpen) { setPaletteOpen(false); return; }
        if (showAddHub) { setShowAddHub(false); return; }
        if (showQuickInvite) { setShowQuickInvite(false); return; }
        if (showSearchBar) { setShowSearchBar(false); return; }
        if (searchOpen) { setSearchOpen(false); return; }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showKeyboardShortcuts, showAddHub, showQuickInvite, showSearchBar, searchOpen, paletteOpen]);
}
