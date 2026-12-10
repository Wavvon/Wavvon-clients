import { useEffect } from "react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { Channel, Hub } from "@shared/types";

export interface UseAppKeybindsParams {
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

// Global keyboard shortcuts: mod+/ shortcuts help, mod+, settings, mod+K
// search bar, mod+P channel palette, mod+shift+M/D/V mute, deafen, voice
// join/leave, mod+F in-channel search, mod+Up/Down hub switch, "/" focus the
// composer, alt+Up/Down unread channel nav, Escape closes whatever overlay is
// topmost.
export function useAppKeybinds({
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
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;
      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable;

      if (mod && e.key === "/") {
        e.preventDefault();
        setShowKeyboardShortcuts((v) => !v);
        return;
      }
      if (mod && e.key === ",") {
        e.preventDefault();
        setShowSettings(true);
        return;
      }
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowSearchBar((v) => !v);
        return;
      }
      if (mod && !e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        toggleMute();
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        toggleDeafen();
        return;
      }
      // Not from a text field, where Mod+Shift+V pastes as plain text.
      if (mod && e.shiftKey && e.key.toLowerCase() === "v" && !inInput) {
        e.preventDefault();
        if (inVoice()) leaveVoice();
        else if (selectedChannel && !selectedChannel.is_category) joinVoice(selectedChannel.id);
        return;
      }
      if (mod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen((v) => !v);
        return;
      }
      if (mod && e.key === "ArrowDown") {
        e.preventDefault();
        const idx = hubs.findIndex((h) => h.hub_id === activeHubIdRef.current);
        const next = hubs[idx + 1];
        if (next) void switchHub(next.hub_id);
        return;
      }
      if (mod && e.key === "ArrowUp") {
        e.preventDefault();
        const idx = hubs.findIndex((h) => h.hub_id === activeHubIdRef.current);
        const next = hubs[idx - 1];
        if (next) void switchHub(next.hub_id);
        return;
      }
      if (!inInput && e.key === "/") {
        e.preventDefault();
        messageInputRef.current?.focus();
        return;
      }
      if (e.altKey && (e.code === "ArrowDown" || e.code === "ArrowUp")) {
        e.preventDefault();
        const hubId = activeHubIdRef.current;
        const unreadSet = hubId ? (unreadByChannel[hubId] ?? {}) : {};
        const visibleChannels = channels.filter((c) => !c.is_category);
        const unreadChannels = visibleChannels.filter((c) => unreadSet[c.id]);
        const pool = unreadChannels.length > 0 ? unreadChannels : visibleChannels;
        const idx = pool.findIndex((c) => c.id === selectedChannel?.id);
        const next = e.code === "ArrowDown"
          ? pool[(idx + 1) % pool.length]
          : pool[(idx - 1 + pool.length) % pool.length];
        if (next) void handleSelectChannel(next);
        return;
      }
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
  }, [hubs, channels, selectedChannel, messageInputRef, unreadByChannel, showKeyboardShortcuts, showAddHub, showQuickInvite, showSearchBar, searchOpen, paletteOpen, inVoice, toggleMute, toggleDeafen, joinVoice, leaveVoice]);
}
