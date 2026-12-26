import { useVoiceBarSlot } from "../../utils/voiceBarSlot";
import { Avatar, avatarTone } from "../Avatar";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  DndContext,
  DragEndEvent,
  DragOverEvent,
  DragOverlay,
  DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { Channel, TreeNode, FlatNode } from "@wavvon/core";
import { BrowseChannelsModal } from "../channels/BrowseChannelsModal";
import { inSidebar } from "../channels/browseChannels";
import { channelPath, findTreeNode, formatPubkey, displayHubAddress } from "@wavvon/core";
import type {
  Hub,
  NotifyMode,
  User,
  VoiceParticipant,
  AllianceInfo,
  AllianceSharedChannel,
  Conversation,
  SoundboardClip,
  SoundboardChip,
  WhisperTarget,
  WhisperList,
  WhisperReplyBind,
} from "../../types";
import { PhoneOffIcon, ChannelIcon, MicOnIcon, MicOffIcon, DeafenIcon, ScreenShareIcon, CameraOnIcon, CameraOffIcon, SpeakerIcon, WhisperIcon, ChevronIcon } from "../Icons";
import { HubClock } from "../HubClock";
import { SortableCategoryItem, SortableChannelItem, VoiceParticipantRow } from "../SortableItems";
import { useMenuInWindow } from "../../hooks/useMenuInWindow";
import { HubMenuItems, createChannelsReason } from "./HubMenuItems";
import { SoundboardPopover } from "../voice/SoundboardPopover";
import { WhisperPanel } from "../voice/WhisperPanel";
import { MicBelowGateWarning } from "../voice/MicBelowGateWarning";
import {
  DRILL_DEPTH, computeIndent, resolveDrillInScope,
  flattenAllianceChannels, allianceChannelIcon, allianceChannelSelectable,
  allianceChannelOffersVoiceJoin, computeDragIntent,
} from "./channelSidebarLayout";
import { isSpawnerChannel, resolveOwnerDisplayName } from "../../utils/spawnerChannels";
import { dmPeerLabel } from "../../utils/dmPeerLabel";
import { MembersIcon } from "../Icons";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";

interface SidebarFlatNode extends FlatNode {
  indentDepth: number;
}

// A category can end up with zero visible descendant channels either
// because it's freshly created and empty (admins build structure
// top-down) or because the server filtered out every descendant channel
// for READ_MESSAGES (nested-channels-ux.md §3.5). The two are
// indistinguishable client-side, so suppression is scoped to non-admins
// only — admins always need to see the categories they're building.
//
// Channels the member hid (channel-browse.md) count as absent, except the one
// they have open. A category whose every channel is hidden goes for admins
// too; one with no channel at all is still being built and stays for them.
export function categoryHasVisibleChannel(node: TreeNode, selectedId: string | null = null): boolean {
  for (const child of node.children) {
    if (!child.node.is_category) {
      if (inSidebar(child.node, selectedId)) return true;
      continue;
    }
    if (categoryHasVisibleChannel(child, selectedId)) return true;
  }
  return false;
}

export function categoryHasAnyChannel(node: TreeNode): boolean {
  return node.children.some((c) => !c.node.is_category || categoryHasAnyChannel(c));
}

// Drag-resize bounds for the channel sidebar. The lower bound keeps the
// voice-controls footer usable; the upper bound protects the message pane.
const SIDEBAR_MIN_W = 220;
const SIDEBAR_MAX_W = 480;
const SIDEBAR_DEFAULT_W = 280;
const SIDEBAR_WIDTH_KEY = "wavvon.sidebarWidth";

function loadSidebarWidth(): number {
  try {
    const n = parseInt(localStorage.getItem(SIDEBAR_WIDTH_KEY) ?? "", 10);
    if (Number.isFinite(n)) return Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_MIN_W, n));
  } catch { /* ignore */ }
  return SIDEBAR_DEFAULT_W;
}

interface SelectedAllianceChannel {
  alliance_id: string;
  alliance_name: string;
  channel: AllianceSharedChannel;
}

interface Props {
  view: "channels" | "dms";
  activeHubId: string | null;
  hubs: Hub[];
  channels: Channel[];
  selectedChannel: Channel | null;
  unreadByChannel: Record<string, Record<string, boolean>>;
  /** Mentions and replies addressed to the member, per hub and channel. */
  mentionsByChannel: Record<string, Record<string, number>>;
  collapsedCategories: Record<string, Record<string, boolean>>;
  voicePartByChannel: Record<string, VoiceParticipant[]>;
  voiceChannelId: string | null;
  /** Overrides the looked-up channel name for the voice HUD label — set from a
   *  voice_move push's `target_channel_name` (events.md §7.1), since a
   *  voice-only-presence destination may not be in the local channel list. */
  voiceChannelNameHint?: string | null;
  selfMuted: boolean;
  selfDeafened: boolean;
  /** Unmuted with VAD on, signal present, threshold never crossed. */
  micBelowGate?: boolean;
  onOpenVoiceSettings?: () => void;
  /** Set while the identity has no home hub: DMs are off, and the DM list says
   *  so with a way to choose one (identity-control-ux.md §1). */
  onChooseHomeHub?: () => void;
  users: User[];
  /** See dmPeerLabel. */
  dmPeerNames?: Record<string, string>;
  publicKey: string | null;
  pingByHub: Record<string, number | null>;
  /** The hub's landing image, shown behind its card; absent on older hubs. */
  hubBannerUrl?: string;
  isAdmin: boolean;
  canOpenHubAdmin?: boolean;
  canOpenHubAdminInvites?: boolean;
  /** Gate for the "Invite people" entry. Wider than isAdmin: a manage_channels
   *  member can create invites too, just via the compact quick-invite modal
   *  rather than the full admin panel. Falls back to isAdmin when omitted. */
  canCreateInvites?: boolean;
  /** `channels.manage`, the hub's gate for creating a channel: the hub menu's
   *  "Create…" and a category's "+" are disabled with the reason without it.
   *  Falls back to isAdmin when omitted. */
  canCreateChannels?: boolean;
  /** Gate for the per-channel settings gear. Wider than isAdmin: a
   * manage_roles member may open channel settings (Permissions tab).
   * Falls back to isAdmin when omitted. */
  canOpenChannelSettings?: boolean;
  hubNotifyMode: Record<string, NotifyMode>;
  hubMuteUntil?: Record<string, number>;
  hubDropdownOpen: boolean;
  /** Active hub's IANA timezone, for the ambient hub-local clock — absent/null
   *  when the hub hasn't set one. */
  hubTimezone?: string | null;
  hideSilenced?: boolean;
  silencedChannelIds?: Set<string>;
  userAlliances: AllianceInfo[];
  allianceChannels: Record<string, AllianceSharedChannel[]>;
  selectedAllianceChannel: SelectedAllianceChannel | null;
  conversations: Conversation[];
  selectedConversation: Conversation | null;
  unreadDms: Record<string, boolean>;
  channelTree: TreeNode[];
  effectiveNotifyMode: (hubId: string, channelId: string) => NotifyMode;
  onToggleCategoryCollapsed: (hubId: string, categoryId: string) => void;
  onHubDropdownOpenChange: (v: boolean) => void;
  onSetHubMode: (hubId: string, mode: NotifyMode) => void;
  onMuteHubUntil?: (hubId: string, until: number) => void;
  onClearHubUnread: (hubId: string) => void;
  onRemoveHub: (hubId: string) => void;
  onOpenHubAdmin: () => void;
  /** Owner/admin on a hub with no channels: reopen the setup templates. */
  onOpenSetupTemplates?: () => void;
  onOpenHubAdminInvites: () => void;
  onOpenQuickInvite?: () => void;
  onOpenCreateChannel: (parentId: string | null, isCategory: boolean) => void;
  onSelectChannel: (channel: Channel) => void;
  onChannelContextMenu: (e: React.MouseEvent, channel: Channel) => void;
  onOpenChannelSettings?: (channel: Channel) => void;
  onVoiceJoin: (channel?: Channel) => void;
  /** The hub has `channels.voice`: only a `voice` channel can be joined, so
   *  a double click on any other channel just opens it. */
  voiceChannelsOnly?: boolean;
  onVoiceLeave: () => void;
  /** Right-click on a voice-roster participant — the mover's "Move to channel…" surface (events.md §7.1). */
  onParticipantContextMenu?: (e: React.MouseEvent, participant: VoiceParticipant, channelId: string) => void;
  onSelectAllianceChannel: (alliance: AllianceInfo, channel: AllianceSharedChannel) => void;
  /** Join voice in a channel an allied hub shares (alliances.md). Omitted
   *  when this hub cannot mint a grant, so the affordance is simply absent
   *  rather than a button that fails. */
  onJoinAllianceVoice?: (alliance: AllianceInfo, channel: AllianceSharedChannel) => void;
  onSelectConversation: (conv: Conversation) => void;
  onOpenFriends?: () => void;
  onToggleSelfMute: () => void;
  onToggleSelfDeafen: () => void;
  onDragEnd: (event: DragEndEvent) => void;
  onToggleHideSilenced?: () => void;
  sharing?: boolean;
  onScreenShare?: () => void;
  /** Set when the hub cannot take a share: the control stays, disabled, with this as its reason. */
  screenShareUnavailableReason?: string;
  /** Present = video toggle enumerates cameras and picks the first available
   *  device when turning video on (the callee decides what to do with it). */
  videoEnabled?: boolean;
  onToggleVideo?: (deviceId?: string) => void;
  voiceGains?: Record<string, number>;
  onSetVoiceGain?: (pk: string, gainPct: number) => void;
  /** Pubkeys currently whispering to the local user. */
  inboundWhispers?: Set<string>;
  /** Pubkeys speaking right now, as the hub broadcasts it (yours included). */
  speaking?: Set<string>;
  /** Pubkeys with their camera on, for the icon beside their name. */
  cameraOn?: Set<string>;
  /** Unsent-draft lookup, keyed by `${hubId}/${channelId}`. Omit to hide the badge. */
  hasDraft?: (draftKey: string) => boolean;
  /** Whisper (events.md whisper follow-up): named target lists (save/load/delete)
   *  are folded in as optional props — present only where the caller has the
   *  backing commands wired. */
  isWhispering?: boolean;
  whisperTargets?: WhisperTarget[];
  whisperLists?: WhisperList[];
  showWhisperPanel?: boolean;
  onToggleWhisperPanel?: () => void;
  onCloseWhisperPanel?: () => void;
  onStartWhisper?: (targets: WhisperTarget[]) => void;
  onStopWhisper?: () => void;
  onSaveWhisperList?: (list: WhisperList) => void;
  onDeleteWhisperList?: (id: string) => void;
  onListWhisperRoles?: () => Promise<Array<{ id: string; name: string }>>;
  whisperReplyBind?: WhisperReplyBind;
  onSetWhisperReplyBind?: (bind: WhisperReplyBind) => void;
  whisperOptout?: boolean;
  onSetWhisperOptout?: (enabled: boolean) => void;
  canUseSoundboard?: boolean;
  onListSoundboardClips?: () => Promise<SoundboardClip[]>;
  onTriggerSoundboardClip?: (clip: SoundboardClip) => void;
  soundboardPlayingClipId?: string | null;
  soundboardChips?: SoundboardChip[];
  /** Show or hide channels for the member (`channels.browse`). Present only on
   *  a hub that has it: without it nothing is hidden and Browse channels is
   *  not offered. */
  onSetChannelShown?: (channelIds: string[], shown: boolean) => Promise<void>;
  /** Answer the onboarding survey again, from Browse channels. Present when
   *  the hub has a survey. */
  onChangeSurveyAnswers?: () => void;
}

export function ChannelSidebar({
  view, activeHubId, hubs, channels, selectedChannel,
  unreadByChannel, mentionsByChannel, collapsedCategories,
  voicePartByChannel, voiceChannelId, voiceChannelNameHint, selfMuted, selfDeafened, micBelowGate, onOpenVoiceSettings, onChooseHomeHub,
  users, dmPeerNames, publicKey, pingByHub, hubBannerUrl, isAdmin, canOpenHubAdmin, canOpenHubAdminInvites, canCreateInvites, canCreateChannels, canOpenChannelSettings, hubNotifyMode, hubMuteUntil, hubDropdownOpen,
  hubTimezone,
  hideSilenced, silencedChannelIds,
  userAlliances, allianceChannels, selectedAllianceChannel,
  conversations, selectedConversation, unreadDms,
  channelTree, effectiveNotifyMode, onToggleCategoryCollapsed,
  onHubDropdownOpenChange, onSetHubMode, onMuteHubUntil, onClearHubUnread, onRemoveHub,
  onOpenHubAdmin, onOpenSetupTemplates, onOpenHubAdminInvites, onOpenQuickInvite, onOpenCreateChannel,
  onSelectChannel, onChannelContextMenu, onOpenChannelSettings,
  onSetChannelShown, onChangeSurveyAnswers,
  onVoiceJoin, onVoiceLeave, onParticipantContextMenu, voiceChannelsOnly,
  onSelectAllianceChannel, onJoinAllianceVoice, onSelectConversation,
  onOpenFriends, onToggleSelfMute, onToggleSelfDeafen,
  onDragEnd, onToggleHideSilenced, sharing, onScreenShare, screenShareUnavailableReason,
  videoEnabled, onToggleVideo,
  voiceGains, onSetVoiceGain, inboundWhispers, speaking, cameraOn, hasDraft,
  isWhispering, whisperTargets, whisperLists, showWhisperPanel,
  onToggleWhisperPanel, onCloseWhisperPanel, onStartWhisper, onStopWhisper,
  onSaveWhisperList, onDeleteWhisperList, onListWhisperRoles,
  whisperReplyBind, onSetWhisperReplyBind, whisperOptout, onSetWhisperOptout,
  canUseSoundboard, onListSoundboardClips, onTriggerSoundboardClip, soundboardPlayingClipId, soundboardChips,
}: Props) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [hubCtxMenu, setHubCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const hubMenuRef = useMenuInWindow(hubCtxMenu?.x ?? 0, hubCtxMenu?.y ?? 0);
  useCloseOnEscape(() => setHubCtxMenu(null), hubCtxMenu !== null);
  useCloseOnEscape(() => onHubDropdownOpenChange(false), hubDropdownOpen);
  const [sidebarWidth, setSidebarWidth] = useState<number>(loadSidebarWidth);
  const resizeDragRef = useRef<{ startX: number; origW: number } | null>(null);

  function onResizeStart(e: React.PointerEvent) {
    resizeDragRef.current = { startX: e.clientX, origW: sidebarWidth };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onResizeMove(e: React.PointerEvent) {
    const d = resizeDragRef.current;
    if (!d) return;
    setSidebarWidth(Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_MIN_W, d.origW + (e.clientX - d.startX))));
  }
  function onResizeEnd() {
    if (!resizeDragRef.current) return;
    resizeDragRef.current = null;
    setSidebarWidth((w) => {
      try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(w)); } catch { /* ignore */ }
      return w;
    });
  }

  const hubHeaderRef = useRef<HTMLDivElement>(null);
  const [channelFocusIndex, setChannelFocusIndex] = useState(0);
  const channelItemRefs = useRef<(HTMLElement | null)[]>([]);
  const [focusedSubtreeId, setFocusedSubtreeId] = useState<string | null>(null);
  const [drillAnnouncement, setDrillAnnouncement] = useState("");
  const whisperBtnRef = useRef<HTMLButtonElement>(null);
  const voiceBarSlot = useVoiceBarSlot();
  const [whisperPanelPos, setWhisperPanelPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);

  // Drill-in focus is per-hub session state (not persisted): clear it when
  // the user switches hubs.
  useEffect(() => {
    setFocusedSubtreeId(null);
  }, [activeHubId]);

  useEffect(() => {
    if (!hubDropdownOpen) return;
    function onOutsideClick(e: MouseEvent) {
      if (hubHeaderRef.current && !hubHeaderRef.current.contains(e.target as Node)) {
        onHubDropdownOpenChange(false);
      }
    }
    document.addEventListener("mousedown", onOutsideClick);
    return () => document.removeEventListener("mousedown", onOutsideClick);
  }, [hubDropdownOpen, onHubDropdownOpenChange]);

  useEffect(() => {
    if (!showWhisperPanel || !whisperBtnRef.current) return;
    const rect = whisperBtnRef.current.getBoundingClientRect();
    // The button sits in the voice room's dock at the foot of the room, so the
    // panel opens toward whichever side has the room.
    const left = Math.min(rect.left, window.innerWidth - 340);
    setWhisperPanelPos(rect.top > window.innerHeight / 2
      ? { bottom: window.innerHeight - rect.top + 4, left }
      : { top: rect.bottom + 4, left });
  }, [showWhisperPanel]);

  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const drillScope = useMemo(
    () => resolveDrillInScope(channelTree, focusedSubtreeId),
    [channelTree, focusedSubtreeId]
  );

  // The focused category can be deleted, or re-parented out from under
  // itself, while drilled in. Either way, once it's no longer resolvable
  // in the current tree we fall back to the full tree — clear the stale
  // focus id so the back-crumb bar doesn't linger with nothing to show.
  useEffect(() => {
    if (focusedSubtreeId && !findTreeNode(channelTree, focusedSubtreeId)) {
      setFocusedSubtreeId(null);
    }
  }, [channelTree, focusedSubtreeId]);

  const focusedRoot = focusedSubtreeId ? findTreeNode(channelTree, focusedSubtreeId) : null;

  const selectedId = selectedChannel?.id ?? null;
  const [browseOpen, setBrowseOpen] = useState(false);

  const flatVisible = useMemo((): SidebarFlatNode[] => {
    const result: SidebarFlatNode[] = [];
    function walk(nodes: TreeNode[]) {
      for (const n of nodes) {
        if (!n.node.is_category && !inSidebar(n.node, selectedId)) continue;
        if (
          n.node.is_category &&
          !categoryHasVisibleChannel(n, selectedId) &&
          !(isAdmin && !categoryHasAnyChannel(n))
        ) continue;
        result.push({
          node: n.node,
          depth: n.depth,
          indentDepth: n.depth - drillScope.depthOffset,
          parentId: n.node.parent_id,
          childrenCount: n.children.length,
        });
        const collapsed = !!(activeHubId && collapsedCategories[activeHubId]?.[n.node.id]);
        if (!collapsed) walk(n.children);
      }
    }
    walk(drillScope.roots);
    if (!hideSilenced) return result;
    const silenced = silencedChannelIds ?? new Set<string>();
    return result.filter((n) => n.node.is_category || !silenced.has(n.node.id));
  }, [drillScope, activeHubId, collapsedCategories, silencedChannelIds, hideSilenced, isAdmin, selectedId]);

  const activeNode = activeId ? flatVisible.find((n) => n.node.id === activeId) : null;

  function focusFirstVisibleItem() {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setChannelFocusIndex(0);
        channelItemRefs.current[0]?.focus();
      });
    });
  }

  const { t } = useTranslation();
  const createReason = canCreateChannels ?? isAdmin ? undefined : createChannelsReason(t);

  function handleFocusSubtree(node: Channel) {
    setFocusedSubtreeId(node.id);
    setDrillAnnouncement(t("channel.sidebar.drill_in.announce", { name: node.name }));
    focusFirstVisibleItem();
  }

  const activeHub = hubs.find((h) => h.hub_id === activeHubId);
  const avatarByKey = useMemo(() => new Map(users.map((u) => [u.public_key, u.avatar])), [users]);
  const activePing = activeHubId ? pingByHub[activeHubId] : undefined;
  const voiceChannelName = voiceChannelNameHint ?? channels.find((c) => c.id === voiceChannelId)?.name;

  function resolveSoundboardChipName(pubkey: string): string {
    const known = users.find((u) => u.public_key === pubkey)?.display_name;
    if (known) return known;
    const inVoice = voiceChannelId
      ? voicePartByChannel[voiceChannelId]?.find((p) => p.public_key === pubkey)?.display_name
      : undefined;
    if (inVoice) return inVoice;
    return formatPubkey(pubkey);
  }

  const notifyModeLabels: Record<NotifyMode, string> = {
    all: t("hub.notifications.all"),
    mentions: t("hub.notifications.mentions"),
    silent: t("hub.notifications.silent"),
  };

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
    setDragOverId(null);
  }

  function handleDragEndWrapped(event: DragEndEvent) {
    setActiveId(null);
    setDragOverId(null);
    onDragEnd(event);
  }

  function handleDragOver(e: DragOverEvent) {
    const overId = e.over ? String(e.over.id) : null;
    const overNode = overId ? flatVisible.find(n => n.node.id === overId) : null;
    if (!overNode?.node.is_category || !e.over) { setDragOverId(null); return; }
    // Same edge-zone rule as the drag-end reparent decision: only highlight
    // as a nest target when the drop would actually nest (nested-channels-ux
    // drag&drop fix) — otherwise this always lit up for any drop on a
    // category, even a root-level reorder past it.
    const intent = computeDragIntent(e.active.rect.current.translated, e.over.rect, true);
    setDragOverId(intent === "nest" ? overId : null);
  }

  function handleToggleVideo() {
    if (!onToggleVideo) return;
    if (videoEnabled) { onToggleVideo(); return; }
    // Turning video on: auto-pick the first available camera when the
    // platform exposes device enumeration (desktop's quick-toggle picker —
    // web omits this until WebVideoSession supports device selection).
    navigator.mediaDevices?.enumerateDevices()
      .then((devices) => {
        const cam = devices.find((d) => d.kind === "videoinput");
        onToggleVideo(cam?.deviceId);
      })
      .catch(() => onToggleVideo());
  }

  const handleChannelKeyDown = useCallback((e: React.KeyboardEvent, index: number) => {
    const node = flatVisible[index];
    if (!node) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = Math.min(index + 1, flatVisible.length - 1);
      setChannelFocusIndex(next);
      channelItemRefs.current[next]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = Math.max(index - 1, 0);
      setChannelFocusIndex(prev);
      channelItemRefs.current[prev]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      setChannelFocusIndex(0);
      channelItemRefs.current[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      const last = flatVisible.length - 1;
      setChannelFocusIndex(last);
      channelItemRefs.current[last]?.focus();
    } else if (e.key === "ArrowLeft" && node.node.is_category && activeHubId) {
      e.preventDefault();
      if (!collapsedCategories[activeHubId]?.[node.node.id]) {
        onToggleCategoryCollapsed(activeHubId, node.node.id);
      }
    } else if (e.key === "ArrowRight" && node.node.is_category && activeHubId) {
      e.preventDefault();
      if (collapsedCategories[activeHubId]?.[node.node.id]) {
        onToggleCategoryCollapsed(activeHubId, node.node.id);
      }
    } else if ((e.key === "Enter" || e.key === " ") && !node.node.is_category && node.node.channel_type !== "banner") {
      e.preventDefault();
      if (isSpawnerChannel(node.node)) {
        onVoiceJoin(node.node);
      } else {
        onSelectChannel(node.node);
      }
    }
  }, [flatVisible, activeHubId, collapsedCategories, onToggleCategoryCollapsed, onSelectChannel, onVoiceJoin]);

  return (
    <nav className="sidebar" style={{ width: sidebarWidth }} aria-label={t("channel.sidebar.label")}>
      <div
        className="sidebar-resize-handle"
        role="separator"
        aria-orientation="vertical"
        aria-label={t("channel.sidebar.resize")}
        onPointerDown={onResizeStart}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeEnd}
        onPointerCancel={onResizeEnd}
        onDoubleClick={() => {
          setSidebarWidth(SIDEBAR_DEFAULT_W);
          try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(SIDEBAR_DEFAULT_W)); } catch { /* ignore */ }
        }}
      />
      {view === "channels" && (
        <div className="hub-header" ref={hubHeaderRef}>
          <button
            className={`hub-header-button hub-card tone-${activeHub ? avatarTone(activeHub.hub_id) : 0}${hubBannerUrl ? " has-banner" : ""}`}
            style={hubBannerUrl ? { ["--hub-banner" as string]: `url("${hubBannerUrl}")` } : undefined}
            aria-expanded={hubDropdownOpen}
            title={activeHub?.hub_url ? displayHubAddress(activeHub.hub_url) : undefined}
            onClick={() => onHubDropdownOpenChange(!hubDropdownOpen)}
          >
            <span className="hub-card-blob one" aria-hidden="true" />
            <span className="hub-card-blob two" aria-hidden="true" />
            <HubClock timezone={hubTimezone} />
            <span className="hub-card-id">
              {activeHub && <Avatar src={activeHub.hub_icon} name={activeHub.hub_name} pubkey={activeHub.hub_id} size={40} />}
              <span className="hub-header-id">
                <span className="hub-header-name">{activeHub?.hub_name ?? t("hub.placeholder_name")}</span>
                <span className="hub-card-counts">
                  {t("hub.card.members", { count: users.length })}
                  {" · "}
                  {t("hub.card.online", { count: users.filter((u) => u.online).length })}
                </span>
              </span>
            </span>
            <span className="hub-header-chevron"><ChevronIcon size={16} dir={hubDropdownOpen ? "up" : "down"} /></span>
          </button>
          {hubDropdownOpen && (
            <div className="hub-dropdown">
              <HubMenuItems
                variant="dropdown"
                onDone={() => onHubDropdownOpenChange(false)}
                activeHubId={activeHubId}
                hubUrl={activeHub?.hub_url}
                isAdmin={isAdmin}
                canOpenHubAdmin={canOpenHubAdmin}
                canOpenHubAdminInvites={canOpenHubAdminInvites}
                canCreateInvites={canCreateInvites}
                canCreateChannels={canCreateChannels}
                hideSilenced={hideSilenced}
                hubNotifyMode={hubNotifyMode}
                hubMuteUntil={hubMuteUntil}
                notifyModeLabels={notifyModeLabels}
                unreadByChannel={unreadByChannel}
                onOpenHubAdmin={onOpenHubAdmin}
                onOpenHubAdminInvites={onOpenHubAdminInvites}
                onOpenQuickInvite={onOpenQuickInvite}
                onOpenCreateChannel={onOpenCreateChannel}
                onSetHubMode={onSetHubMode}
                onMuteHubUntil={onMuteHubUntil}
                onToggleHideSilenced={onToggleHideSilenced}
                onClearHubUnread={onClearHubUnread}
                onRemoveHub={onRemoveHub}
              />
            </div>
          )}
        </div>
      )}

      <div
        className="sidebar-scroll"
        onContextMenu={view === "channels" ? (e) => {
          e.preventDefault();
          setHubCtxMenu({ x: e.clientX, y: e.clientY });
        } : undefined}
      >
        {view !== "dms" ? (
          <>
            <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
              {drillAnnouncement}
            </div>
            {onSetChannelShown && (
              <button
                type="button"
                className="sidebar-browse-channels"
                onClick={() => setBrowseOpen(true)}
              >
                {t("channel.browse.button")}
              </button>
            )}
            {browseOpen && onSetChannelShown && (
              <BrowseChannelsModal
                channels={channels}
                unread={(activeHubId && unreadByChannel[activeHubId]) || {}}
                onSetShown={onSetChannelShown}
                onChangeAnswers={onChangeSurveyAnswers ? () => {
                  setBrowseOpen(false);
                  onChangeSurveyAnswers();
                } : undefined}
                onClose={() => setBrowseOpen(false)}
              />
            )}
            {focusedSubtreeId && focusedRoot && (
              <nav className="sidebar-drill-crumb" aria-label={t("channel.sidebar.drill_back.aria")}>
                <button
                  type="button"
                  className="sidebar-drill-crumb-item"
                  onClick={() => setFocusedSubtreeId(null)}
                >
                  {t("channel.sidebar.drill_back.root")}
                </button>
                {channelPath(channels, focusedSubtreeId).map((crumb, i, arr) => (
                  <React.Fragment key={crumb.id}>
                    <span className="sidebar-drill-crumb-sep" aria-hidden="true">›</span>
                    <button
                      type="button"
                      className={`sidebar-drill-crumb-item ${i === arr.length - 1 ? "current" : ""}`}
                      disabled={i === arr.length - 1}
                      onClick={() => setFocusedSubtreeId(crumb.id)}
                    >
                      {crumb.name}
                    </button>
                  </React.Fragment>
                ))}
              </nav>
            )}
            <DndContext
              sensors={dndSensors}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEndWrapped}
              onDragOver={handleDragOver}
            >
              <SortableContext
                items={flatVisible.map((n) => n.node.id)}
                strategy={verticalListSortingStrategy}
              >
                <ul className="channel-list">
                  {flatVisible.map((n, index) => {
                    const indent = computeIndent(n.indentDepth);
                    return n.node.is_category ? (
                      <SortableCategoryItem
                        key={n.node.id}
                        channel={n.node}
                        collapsed={!!activeHubId && !!collapsedCategories[activeHubId]?.[n.node.id]}
                        childCount={n.childrenCount}
                        style={{ paddingLeft: indent.paddingLeft }}
                        depth={n.depth}
                        depthOverflow={indent.overflow}
                        isDragTarget={dragOverId === n.node.id}
                        tabIndex={channelFocusIndex === index ? 0 : -1}
                        itemRef={(el) => { channelItemRefs.current[index] = el; }}
                        onToggleCollapsed={() => {
                          if (activeHubId) onToggleCategoryCollapsed(activeHubId, n.node.id);
                        }}
                        onContextMenu={(e) => { e.stopPropagation(); onChannelContextMenu(e, n.node); }}
                        onKeyDown={(e) => handleChannelKeyDown(e, index)}
                        onAdd={() => onOpenCreateChannel(n.node.id, false)}
                        addDisabledReason={createReason}
                        onSettings={(canOpenChannelSettings ?? isAdmin) && onOpenChannelSettings ? (_e) => onOpenChannelSettings!(n.node) : undefined}
                        onFocusSubtree={n.depth >= DRILL_DEPTH ? () => handleFocusSubtree(n.node) : undefined}
                        focusSubtreeLabel={t("channel.sidebar.drill_in", { name: n.node.name })}
                      />
                    ) : (
                      <SortableChannelItem
                        key={n.node.id}
                        channel={n.node}
                        activeHubId={activeHubId}
                        selected={selectedChannel?.id === n.node.id}
                        unread={!!activeHubId && !!unreadByChannel[activeHubId]?.[n.node.id]}
                        unreadCount={activeHubId ? Object.keys(unreadByChannel[activeHubId] ?? {}).filter(id => id === n.node.id).length : 0}
                        mentionCount={activeHubId ? mentionsByChannel[activeHubId]?.[n.node.id] ?? 0 : 0}
                        muted={!!activeHubId && effectiveNotifyMode(activeHubId, n.node.id) === "silent"}
                        // Full roster for every voice channel INCLUDING the one
                        // we're in — blanking our own channel (f3ee45e's
                        // "duplicate self" fix) meant you never saw yourself (or
                        // anyone) under the channel you joined. The footer voice
                        // bar duplicating this is fine: it's the controls
                        // surface (gain sliders); the row is who-is-where.
                        participants={voicePartByChannel[n.node.id] ?? []}
                        selfPubkey={publicKey}
                        isCurrentVoiceChannel={voiceChannelId === n.node.id}
                        hubUrl={activeHub?.hub_url}
                        ownerDisplayName={resolveOwnerDisplayName(n.node.owner_pubkey, users)}
                        style={{ paddingLeft: indent.paddingLeft }}
                        depth={n.depth}
                        depthOverflow={indent.overflow}
                        tabIndex={channelFocusIndex === index ? 0 : -1}
                        itemRef={(el) => { channelItemRefs.current[index] = el; }}
                        voiceGains={voiceGains}
                        onSetVoiceGain={onSetVoiceGain}
                        inboundWhispers={inboundWhispers}
                        avatars={avatarByKey}
                        speaking={speaking}
                        cameraOn={cameraOn}
                        soundboardChips={voiceChannelId === n.node.id ? soundboardChips : undefined}
                        hasDraft={hasDraft}
                        onClick={() => {
                          setChannelFocusIndex(index);
                          if (isSpawnerChannel(n.node)) {
                            onVoiceJoin(n.node);
                          } else {
                            onSelectChannel(n.node);
                          }
                        }}
                        joinable={!isSpawnerChannel(n.node) && (!voiceChannelsOnly || n.node.channel_type === "voice")}
                        onDoubleClick={() => {
                          if (isSpawnerChannel(n.node) || voiceChannelId === n.node.id) return;
                          if (voiceChannelsOnly && n.node.channel_type !== "voice") return;
                          onVoiceJoin(n.node);
                        }}
                        onContextMenu={(e) => { e.stopPropagation(); onChannelContextMenu(e, n.node); }}
                        onKeyDown={(e) => handleChannelKeyDown(e, index)}
                        onSettings={(canOpenChannelSettings ?? isAdmin) && onOpenChannelSettings ? (_e) => onOpenChannelSettings!(n.node) : undefined}
                        onParticipantContextMenu={onParticipantContextMenu ? (e, p) => onParticipantContextMenu(e, p, n.node.id) : undefined}
                      />
                    );
                  })}
                </ul>
              </SortableContext>
              <DragOverlay>
                {activeNode && (
                  <div
                    className={`channel-drag-ghost ${activeNode.node.is_category ? "is-category" : ""}`}
                    style={{ paddingLeft: computeIndent(activeNode.indentDepth).paddingLeft }}
                  >
                    {activeNode.node.is_category
                      ? `▾ ${activeNode.node.name}`
                      : <><ChannelIcon icon={activeNode.node.icon} customIconSvg={activeNode.node.custom_icon_svg} />{" "}{activeNode.node.name}</>}
                  </div>
                )}
              </DragOverlay>
            </DndContext>
            {channels.length === 0 && (onOpenSetupTemplates ? (
              <div className="muted" style={{ padding: "var(--space-2) var(--space-3)" }}>
                <p>{t("channel.empty_owner")}</p>
                <button type="button" className="btn-secondary" onClick={onOpenSetupTemplates}>
                  {t("channel.empty_owner_templates")}
                </button>
              </div>
            ) : <p className="muted">{t("channel.no_channels")}</p>)}

            {userAlliances.length > 0 && (
              <div className="sidebar-alliances">
                {userAlliances.map((a) => {
                  const allChans = allianceChannels[a.id] ?? [];
                  const remoteOnly = allChans.filter(
                    (c) => !channels.find((local) => local.id === c.channel_id)
                  );
                  if (remoteOnly.length === 0) return null;
                  const flat = flattenAllianceChannels(remoteOnly);
                  return (
                    <div key={a.id} className="sidebar-alliance-group">
                      <div className="sidebar-header sidebar-header-alliance">
                        <h3>🤝 {a.name}</h3>
                      </div>
                      <ul className="channel-list">
                        {flat.map(({ channel: c, depth }) => {
                          const indentPx = 12 + depth * 14;
                          if (c.is_category) {
                            return (
                              <li
                                key={c.channel_id}
                                className="channel-item alliance-category"
                                style={{ paddingLeft: indentPx }}
                                title={onJoinAllianceVoice && allianceChannelOffersVoiceJoin(c) ? t("channel.sidebar.dblclick_join") : t("alliance.channel.hosted_on", { hub: c.hub_name })}
                              >
                                {allianceChannelIcon(c)} {c.channel_name}
                              </li>
                            );
                          }
                          const clickable = allianceChannelSelectable(c);
                          const isSelected =
                            selectedAllianceChannel?.alliance_id === a.id &&
                            selectedAllianceChannel.channel.channel_id === c.channel_id;
                          return (
                            <li
                              key={c.channel_id}
                              className={`channel-item ${isSelected ? "selected" : ""} ${clickable ? "" : "alliance-noninteractive"}`}
                              style={{ paddingLeft: indentPx }}
                              onClick={clickable ? () => onSelectAllianceChannel(a, c) : undefined}
                              // A shared voice room joins on a double-click, as a local one does
                              // (through the same confirmation as the speaker button).
                              onDoubleClick={onJoinAllianceVoice && allianceChannelOffersVoiceJoin(c) ? () => onJoinAllianceVoice(a, c) : undefined}
                              aria-disabled={clickable ? undefined : true}
                              title={c.unreachable ? t("alliance.channel.unreachable", { hub: c.hub_name }) : t("alliance.channel.hosted_on", { hub: c.hub_name })}
                            >
                              {allianceChannelIcon(c)} {c.channel_name}
                              {onJoinAllianceVoice && allianceChannelOffersVoiceJoin(c) && (
                                <button
                                  className="btn-icon alliance-voice-join"
                                  title={t("alliance.voice.join_title", { hub: c.hub_name })}
                                  aria-label={t("alliance.voice.join_title", { hub: c.hub_name })}
                                  onClick={(e) => { e.stopPropagation(); onJoinAllianceVoice(a, c); }}
                                >
                                  <SpeakerIcon size={13} />
                                </button>
                              )}
                              <span className="alliance-channel-host">
                                {c.unreachable ? t("alliance.channel.unreachable", { hub: c.hub_name }) : c.hub_name}
                              </span>
                              {/* Who is in a shared room, as under a local one: the
                                  visitor's own client hears the roster on the
                                  owning hub's socket (Wavvon-clients#1064). */}
                              {(voicePartByChannel[c.channel_id]?.length ?? 0) > 0 && (
                                <ul className="channel-participants" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                                  {voicePartByChannel[c.channel_id]!.map((p) => (
                                    <VoiceParticipantRow
                                      key={p.public_key}
                                      participant={p}
                                      avatar={avatarByKey?.get(p.public_key)}
                                      speaking={speaking?.has(p.public_key)}
                                      cameraOn={cameraOn?.has(p.public_key)}
                                      gain={voiceGains?.[p.public_key] ?? 100}
                                      isWhisperingToMe={inboundWhispers?.has(p.public_key)}
                                      soundboardChips={voiceChannelId === c.channel_id ? soundboardChips : undefined}
                                      onSetGain={onSetVoiceGain}
                                    />
                                  ))}
                                </ul>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}


          </>
        ) : (
          <>
            <div className="sidebar-header">
              <h3>{t("dm.header.title")}</h3>
              {/* Friends is only rendered when a handler is actually wired
                  (avoids a dead button on callers that haven't built it yet). */}
              {onOpenFriends && (
                <button className="btn-icon" onClick={onOpenFriends} title={t("friends.title")}>
                  <MembersIcon />
                </button>
              )}
            </div>
            <ul className="channel-list">
              {[...conversations]
                .sort((a, b) => (b.last_activity_at ?? b.created_at) - (a.last_activity_at ?? a.created_at))
                .map((c) => {
                  const others = c.members.filter((m) => m !== publicKey);
                  const label = others
                    .map((k) => dmPeerLabel(k, users, dmPeerNames))
                    .join(", ");
                  const unread = !!unreadDms[c.id];
                  return (
                    <li
                      key={c.id}
                      className={`channel-item ${selectedConversation?.id === c.id ? "selected" : ""} ${unread ? "unread" : ""}`}
                      onClick={() => onSelectConversation(c)}
                    >
                      {unread && <span className="channel-unread-dot" />}
                      <span className="channel-name">@ {label || "(empty)"}</span>
                    </li>
                  );
                })}
            </ul>
            {onChooseHomeHub && (
              <p className="muted" role="status">
                {t("identity.needs_home_hub")}{" "}
                <button type="button" className="btn-small" onClick={onChooseHomeHub}>{t("identity.page.choose_hub")}</button>
              </p>
            )}
            {!onChooseHomeHub && conversations.length === 0 && (
              <p className="muted">{t("dm.no_conversations")}</p>
            )}
          </>
        )}
      </div>

      {view === "channels" && hubCtxMenu && (
        <div
          className="context-menu-overlay"
          onClick={() => setHubCtxMenu(null)}
          onContextMenu={(e) => { e.preventDefault(); setHubCtxMenu(null); }}
        >
          <div
            ref={hubMenuRef}
            className="context-menu"
            style={{ top: hubCtxMenu.y, left: hubCtxMenu.x }}
            onClick={(e) => e.stopPropagation()}
          >
            <HubMenuItems
              variant="context"
              onDone={() => setHubCtxMenu(null)}
              activeHubId={activeHubId}
              hubUrl={activeHub?.hub_url}
              isAdmin={isAdmin}
              canOpenHubAdmin={canOpenHubAdmin}
              canOpenHubAdminInvites={canOpenHubAdminInvites}
              canCreateInvites={canCreateInvites}
              canCreateChannels={canCreateChannels}
              hideSilenced={hideSilenced}
              hubNotifyMode={hubNotifyMode}
              hubMuteUntil={hubMuteUntil}
              notifyModeLabels={notifyModeLabels}
              unreadByChannel={unreadByChannel}
              onOpenHubAdmin={onOpenHubAdmin}
              onOpenHubAdminInvites={onOpenHubAdminInvites}
              onOpenQuickInvite={onOpenQuickInvite}
              onOpenCreateChannel={onOpenCreateChannel}
              onSetHubMode={onSetHubMode}
              onMuteHubUntil={onMuteHubUntil}
              onToggleHideSilenced={onToggleHideSilenced}
              onClearHubUnread={onClearHubUnread}
              onRemoveHub={onRemoveHub}
            />
          </div>
        </div>
      )}

      <div className="user-info">
        {voiceChannelId && (
          <>
            {micBelowGate && onOpenVoiceSettings && <MicBelowGateWarning onOpenSensitivity={onOpenVoiceSettings} />}
            <div className="user-actions">
              <span className="voice-footer-dot" aria-hidden="true" />
              <span className="voice-status-label">
                <strong className="voice-status-room">{voiceChannelName}</strong>
                {typeof activePing === "number" && <span className="muted"> · {t("voice.footer.ping", { ms: activePing })}</span>}
              </span>
              <div className="user-actions-icons">
                <button
                  onClick={onToggleSelfMute}
                  className={`btn-icon-gear ${selfMuted ? "active" : ""}`}
                  aria-pressed={selfMuted}
                  aria-label={selfMuted ? t("voice.unmute") : t("voice.mute")}
                  title={selfMuted ? t("voice.unmute.short") : t("voice.mute.short")}
                >
                  {selfMuted ? <MicOffIcon /> : <MicOnIcon />}
                </button>
                <button
                  onClick={onToggleSelfDeafen}
                  className={`btn-icon-gear ${selfDeafened ? "active" : ""}`}
                  aria-pressed={selfDeafened}
                  aria-label={selfDeafened ? t("voice.undeafen") : t("voice.deafen")}
                  title={selfDeafened ? t("voice.undeafen") : t("voice.deafen")}
                >
                  <DeafenIcon muted={selfDeafened} />
                </button>
                <button
                  onClick={onVoiceLeave}
                  className="btn-icon-gear voice-call-btn end"
                  title={t("voice.leave")}
                  aria-label={t("voice.leave")}
                >
                  <PhoneOffIcon />
                </button>
                {voiceBarSlot && createPortal(
                  <div className="voice-media-bar" role="toolbar" aria-label={t("voice.bar.label")}>
                    {/* The dock is the room's own controls: you (mic, sound, camera),
                        what you put in the room, and leaving. Mic, sound and leave are
                        also in the sidebar footer, which a phone keeps in another panel. */}
                    <div className="voice-dock-group self">
                      <button onClick={onToggleSelfMute} className={`btn-icon-gear${selfMuted ? " active" : ""}`} aria-pressed={selfMuted} aria-label={selfMuted ? t("voice.unmute") : t("voice.mute")} title={selfMuted ? t("voice.unmute.short") : t("voice.mute.short")}>
                        {selfMuted ? <MicOffIcon /> : <MicOnIcon />}
                      </button>
                      <button onClick={onToggleSelfDeafen} className={`btn-icon-gear${selfDeafened ? " active" : ""}`} aria-pressed={selfDeafened} aria-label={selfDeafened ? t("voice.undeafen") : t("voice.deafen")} title={selfDeafened ? t("voice.undeafen") : t("voice.deafen")}>
                        <DeafenIcon muted={selfDeafened} />
                      </button>
                      {onToggleVideo && (
                        <button
                          onClick={handleToggleVideo}
                          className={`btn-icon-gear${videoEnabled ? " on" : ""}`}
                          aria-pressed={videoEnabled}
                          title={videoEnabled ? t("voice.camera.off") : t("voice.camera.on")}
                          aria-label={videoEnabled ? t("voice.camera.off") : t("voice.camera.on")}
                        >
                          {videoEnabled ? <CameraOnIcon /> : <CameraOffIcon />}
                        </button>
                      )}
                    </div>
                    <div className="voice-dock-group media">
                    {onScreenShare && (
                      <button
                        onClick={onScreenShare}
                        className={`btn-icon-gear ${sharing ? "active" : ""}`}
                        disabled={!sharing && !!screenShareUnavailableReason}
                        title={sharing ? t("voice.screen_share.stop") : screenShareUnavailableReason ?? t("voice.screen_share")}
                      >
                        <ScreenShareIcon />
                      </button>
                    )}
                    {onToggleWhisperPanel && (
                      <button
                        ref={whisperBtnRef}
                        onClick={onToggleWhisperPanel}
                        className={`btn-icon-gear ${isWhispering ? "active" : ""}`}
                        title={t("voice.whisper", "Whisper")}
                        aria-pressed={!!isWhispering}
                      >
                        <WhisperIcon size={15} />
                      </button>
                    )}
                    {showWhisperPanel && whisperPanelPos && onCloseWhisperPanel && createPortal(
                      <div style={{ position: "fixed", top: whisperPanelPos.top, bottom: whisperPanelPos.bottom, left: Math.max(8, whisperPanelPos.left), zIndex: 9999 }}>
                        <WhisperPanel
                          voiceParticipants={
                            voiceChannelId
                              ? (voicePartByChannel[voiceChannelId] ?? []).filter(
                                  (p) => p.public_key !== publicKey,
                                )
                              : []
                          }
                          voiceChannels={channels.filter(c => !c.is_category)}
                          isWhispering={!!isWhispering}
                          whisperTargets={whisperTargets ?? []}
                          whisperLists={whisperLists ?? []}
                          onStartWhisper={onStartWhisper ?? (() => {})}
                          onStopWhisper={onStopWhisper ?? (() => {})}
                          onSaveList={onSaveWhisperList ?? (() => {})}
                          onDeleteList={onDeleteWhisperList ?? (() => {})}
                          onClose={onCloseWhisperPanel}
                          whisperOptout={whisperOptout}
                          onSetWhisperOptout={onSetWhisperOptout}
                          onListWhisperRoles={onListWhisperRoles}
                          whisperReplyBind={whisperReplyBind}
                          onSetWhisperReplyBind={onSetWhisperReplyBind}
                        />
                      </div>,
                      document.body
                    )}
                    {canUseSoundboard && onTriggerSoundboardClip && onListSoundboardClips && (
                      <SoundboardPopover
                        onListClips={onListSoundboardClips}
                        onTrigger={onTriggerSoundboardClip}
                        playingClipId={soundboardPlayingClipId ?? null}
                        disabledReason={selfDeafened ? t("voice.soundboard_deafened") : null}
                      />
                    )}
                    </div>
                    <button onClick={onVoiceLeave} className="voice-dock-leave" title={t("voice.leave")} aria-label={t("voice.leave")}>
                      <PhoneOffIcon />
                    </button>
                  </div>,
                  voiceBarSlot,
                )}
              </div>
            </div>
            {soundboardChips && soundboardChips.length > 0 && (
              <div className="soundboard-chips">
                {soundboardChips.map((chip) => (
                  <span key={chip.id} className="soundboard-chip">
                    {t("voice.soundboard_played", {
                      name: resolveSoundboardChipName(chip.public_key),
                      clip: chip.clip_name,
                    })}
                  </span>
                ))}
              </div>
            )}
          </>
        )}

      </div>
    </nav>
  );
}
