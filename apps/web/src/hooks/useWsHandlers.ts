import { forumUnread, type ForumNews } from "@wavvon/ui";
import { useMemo, useRef } from "react";
import { onIdentitySocketEvent } from "../platform/identityStatus";
import type { RefObject } from "react";
import {
  activeSession, getSession, sendSetStatusTo, listChannels, reauthorizeHub,
  refreshHubInfo, listHubs, fetchAllUsers, HubApiError, shareHomeHubs,
} from "@platform";
import type { WsHandlers } from "@platform";
import { classifyHubRefusal, playMentionPing, playSound, takeAppJoin, appSessionKey } from "@wavvon/core";
import { addressedToMe, CHANNEL_ACCESS_CHANGED, CHANNEL_MEMBERS_CHANGED, CHANNEL_RESYNC, FORUM_CHANGED, notifyDelivery, POLL_DELETED, POLL_VOTES } from "@wavvon/ui";
import type { Channel, Message, User, Hub, MeInfo, NotifyMode } from "@shared/types";
import type { AppCloseEvent, AppLaunchEvent, AppOpenEvent, PresenceStatus } from "../types";
import i18n from "@wavvon/i18n";
import { PINS_CHANGED } from "../utils/pinsChanged";

/** How long to leave a hub alone before signing in again when its socket no
 *  longer retries by itself. */
const REFUSED_RETRY_MS = 30_000;

export interface UseWsHandlersParams {
  activeHubIdRef: RefObject<string | null>;
  hubsRef: RefObject<Hub[]>;
  viewRef: RefObject<"channels" | "dms">;
  selectedChannelRef: RefObject<Channel | null>;
  meInfoRef: RefObject<MeInfo | null>;
  publicKeyRef: RefObject<string | null>;
  myPresenceRef: RefObject<{ status: PresenceStatus; custom: string | null }>;
  effectiveNotifyModeRef: RefObject<(hubId: string, channelId: string) => NotifyMode>;
  mentionPingEnabledRef: RefObject<boolean>;
  whisperOptoutRef: RefObject<boolean>;
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  setStickToBottom: React.Dispatch<React.SetStateAction<boolean>>;
  setNewWhileScrolledUp: React.Dispatch<React.SetStateAction<number>>;
  bumpUnread: (hubId: string, channelId: string, mention?: boolean) => void;
  setUsers: React.Dispatch<React.SetStateAction<User[]>>;
  setChannels: React.Dispatch<React.SetStateAction<Channel[]>>;
  setHubs: React.Dispatch<React.SetStateAction<Hub[]>>;
  setActiveHubTimezone: React.Dispatch<React.SetStateAction<string | null>>;
  /** Roles changed on the open hub: read `/me` again (own roles, and through
   *  them the composer's role list). */
  onRolesChanged: () => void;
  loadVoiceRoster: () => Promise<void>;
  onDm: (raw: unknown) => void;
  onDmMemberChanged: (raw: unknown) => void;
  onDmDeliveryFailed: (raw: unknown) => void;
  onDmHubStatus: (hubId: string, connected: boolean) => void;
  receiveTyping: (raw: Record<string, unknown>) => void;
  onScreenShare: (raw: unknown) => boolean;
  onStreamSocket: (hubId: string, connected: boolean) => void;
  receiveSoundboardPlayed: (raw: unknown) => void;
  handleStatusChange: (hubId: string, hubName: string, connected: boolean, setAssertive: (msg: string) => void) => void;
  setAssertiveAnnouncement: (msg: string) => void;
  showHubError: (msg: string) => void;
  /** Any hub's message delete, active or not (the Saved list marks it). */
  onAnyMessageDeleted: (hubId: string, messageId: string) => void;
  // Function declarations are hoisted, so the frozen memo below could close
  // over loadHubData directly like the original App did — but loadHubData is
  // now a prop passed in fresh on every render, and the memo (deps []) only
  // ever sees the FIRST render's value unless read through a ref. Filled by
  // App every render (`loadHubDataRef.current = loadHubData`), same pattern
  // as stableHandlersRef below.
  loadHubDataRef: RefObject<() => Promise<void>>;
  /** The allies' channels, read again. */
  loadAlliancesRef: RefObject<() => Promise<unknown>>;
  /** The open hub, while it does not answer. */
  unreachableHubIdRef: RefObject<string | null>;
  /** The open channel's messages, read again. */
  refreshOpenChannelRef: RefObject<() => Promise<void>>;
  /** Watches the voice room on screen again, on a socket that is new. */
  watchViewedRoomRef: RefObject<() => void>;
  voiceOnVoiceState: (raw: unknown) => void;
  voiceOnVoiceZoneState: (raw: unknown) => void;
  voiceOnVoiceZoneCreated: (raw: unknown) => void;
  voiceOnVoiceZoneDestroyed: (raw: unknown) => void;
  voiceOnVoicePositionUpdated: (raw: unknown) => void;
  voiceOnVoicePositionRefused: () => void;
  handleVideoMessage: (raw: Record<string, unknown>) => void;
  receiveWhisperEvent: (senderPubkey: string, isWhisper: boolean) => void;
  onVoiceMovePush: (raw: unknown) => void;
  onVoiceKickedPush: (raw: unknown) => void;
  setActiveApps: React.Dispatch<React.SetStateAction<Map<string, AppLaunchEvent>>>;
  setActiveOpenApp: React.Dispatch<React.SetStateAction<{ event: AppOpenEvent; hubUrl: string } | null>>;
}

// The full WS handler registry (WsHandlers), frozen once (useMemo, deps []) so
// hub sessions opened at any point in the app's life always call the SAME
// handler object — everything it reads must be a ref, a stable setter, or a
// module-level function. `stableHandlersRef` mirrors it every render so
// onReauthNeeded (which needs the latest registry to re-authenticate with)
// always sees the current one despite being defined inside the frozen memo.
export function useWsHandlers(deps: UseWsHandlersParams) {
  const {
    activeHubIdRef, hubsRef, viewRef, selectedChannelRef, meInfoRef, publicKeyRef,
    myPresenceRef, effectiveNotifyModeRef, mentionPingEnabledRef, whisperOptoutRef,
    setMessages, setStickToBottom, setNewWhileScrolledUp, bumpUnread,
    setUsers, setChannels, setHubs, setActiveHubTimezone, onRolesChanged, loadVoiceRoster,
    onDm, onDmMemberChanged, onDmDeliveryFailed, onDmHubStatus, receiveTyping, onScreenShare, onStreamSocket,
    receiveSoundboardPlayed, handleStatusChange, setAssertiveAnnouncement, showHubError, onAnyMessageDeleted,
    unreachableHubIdRef, loadHubDataRef, loadAlliancesRef, refreshOpenChannelRef, watchViewedRoomRef, voiceOnVoiceState, voiceOnVoiceZoneState, voiceOnVoiceZoneCreated,
    voiceOnVoiceZoneDestroyed, voiceOnVoicePositionUpdated, voiceOnVoicePositionRefused, handleVideoMessage,
    receiveWhisperEvent, onVoiceMovePush, onVoiceKickedPush, setActiveApps, setActiveOpenApp,
  } = deps;

  const stableHandlersRef = useRef<WsHandlers>({});
  const reauthInFlight = useRef<Set<string>>(new Set());
  // Hubs that turned us away: asked again on this timer only, so an unban or
  // an approval is noticed without knocking all the time.
  const refusedRetry = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // Messages already told about: a member of two allied hubs gets a shared
  // channel's from both.
  const notified = useRef<Set<string>>(new Set());

  /** Reads all a channel shows again, whatever kind it is. */
  function resyncChannel(channelId: string) {
    if (selectedChannelRef.current?.id === channelId) void refreshOpenChannelRef.current();
    for (const type of [CHANNEL_RESYNC, FORUM_CHANGED, PINS_CHANGED, CHANNEL_MEMBERS_CHANGED]) {
      window.dispatchEvent(new CustomEvent(type, { detail: channelId }));
    }
  }

  const stableHandlers: WsHandlers = useMemo(() => ({
    onMessage: (raw) => {
      const m = raw as Record<string, unknown>;
      const type = m.type as string;
      const msgHubId = m._hub_id as string | undefined;
      const activeHub = activeHubIdRef.current;
      if (type === "message") {
        const msg = m.message as Message | undefined;
        if (!msg) return;
        receiveTyping({ type: "typing", channel_id: m.channel_id, public_key: msg.sender, typing: false });
        const selCh = selectedChannelRef.current;
        const isActiveHub = msgHubId === activeHub;
        const isActiveChannel = isActiveHub && m.channel_id === selCh?.id;
        const myPk = publicKeyRef.current;
        // Role names only for the open hub: the roles are that hub's.
        const myRoleNames = isActiveHub
          ? (meInfoRef.current?.roles ?? []).filter((r) => r.mentionable).map((r) => r.name)
          : [];
        const addressed = addressedToMe(msg, meInfoRef.current?.display_name, myPk, myRoleNames);
        const d = notifyDelivery({
          mode: msgHubId && typeof m.channel_id === "string"
            ? effectiveNotifyModeRef.current(msgHubId, m.channel_id)
            : "all",
          own: msg.sender === myPk,
          addressed,
          // Behind the direct messages the channel is open but not seen.
          // One of two allied hubs brings what is read on the other.
          inActiveChannel: m.channel_id === selCh?.id && viewRef.current === "channels",
          dnd: myPresenceRef.current.status === "dnd",
          focused: typeof document !== "undefined" && document.hasFocus(),
        });
        if (isActiveChannel) {
          if (d.messageSound) playSound("message");
          setMessages((prev) => prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]);
          setStickToBottom((stick) => { if (stick) setNewWhileScrolledUp(0); else setNewWhileScrolledUp((n) => n + 1); return stick; });
        }
        if (d.unread && msgHubId && m.channel_id) {
          bumpUnread(msgHubId, m.channel_id as string, d.unreadMention);
        }
        if (notified.current.has(msg.id)) return;
        if (notified.current.size > 500) notified.current.clear();
        notified.current.add(msg.id);
        if (d.mentionPing && mentionPingEnabledRef.current) {
          try { playMentionPing(); } catch { /* audio context may not be ready */ }
        }
        if (d.systemNotification && typeof Notification !== "undefined" && Notification.permission === "granted") {
          const name = msg.sender_name ?? i18n.t("notify.someone");
          const hubName = hubsRef.current.find((h) => h.hub_id === msgHubId)?.hub_name ?? "";
          new Notification(
            !addressed
              ? i18n.t("notify.new_message", { name, hub: hubName })
              : msg.reply_to?.sender === myPk
                ? i18n.t("notify.replied_you", { name })
                : i18n.t("notify.mentioned_you", { name }),
            { body: msg.content.slice(0, 100), tag: msg.id },
          );
        }
      } else if (type === "message_edited") {
        if (msgHubId !== activeHub) return;
        if (m.channel_id !== selectedChannelRef.current?.id) return;
        const msg = m.message as Message | undefined;
        if (msg) setMessages((prev) => prev.map((x) => x.id === msg.id ? msg : x));
      } else if (type === "message_deleted") {
        if (msgHubId && typeof m.message_id === "string") onAnyMessageDeleted(msgHubId, m.message_id);
        if (msgHubId !== activeHub) return;
        if (m.channel_id !== selectedChannelRef.current?.id) return;
        const id = m.message_id as string;
        if (id) setMessages((prev) => prev.filter((x) => x.id !== id));
      } else if (type === "forum_event") {
        if (msgHubId === activeHub && typeof m.channel_id === "string") {
          window.dispatchEvent(new CustomEvent(FORUM_CHANGED, { detail: m.channel_id }));
        }
        if (msgHubId && typeof m.channel_id === "string" && forumUnread(m.event as ForumNews, {
          mode: effectiveNotifyModeRef.current(msgHubId, m.channel_id),
          me: publicKeyRef.current,
          inActiveChannel: m.channel_id === selectedChannelRef.current?.id && viewRef.current === "channels",
          dnd: myPresenceRef.current.status === "dnd",
        })) bumpUnread(msgHubId, m.channel_id);
      } else if (type === "reactions_updated") {
        if (msgHubId !== activeHub) return;
        if (m.channel_id !== selectedChannelRef.current?.id) return;
        const msgId = m.message_id as string | undefined;
        const reactions = m.reactions as Message["reactions"] | undefined;
        if (msgId && reactions) {
          setMessages((prev) => prev.map((x) => {
            if (x.id !== msgId) return x;
            const myEmojis = new Set(
              (x.reactions ?? []).filter((r) => r.me).map((r) => r.emoji)
            );
            return {
              ...x,
              reactions: reactions.map((r) => ({ ...r, me: myEmojis.has(r.emoji) })),
            };
          }));
        }
      }
    },
    onDm: (raw) => {
      receiveTyping({ ...(raw as Record<string, unknown>), type: "dm_typing", typing: false });
      onDm(raw);
    },
    // Whichever hub is open: the cameras are those of the room's own hub.
    onVideo: (raw) => handleVideoMessage(raw as Record<string, unknown>),
    onWhisper: (raw) => {
      const m = raw as { type?: string; sender_pubkey?: string; _hub_id?: string };
      if (m._hub_id !== activeHubIdRef.current || !m.sender_pubkey) return;
      receiveWhisperEvent(m.sender_pubkey, m.type === "voice_whisper_started");
    },
    onVoiceMove: (raw) => {
      const m = raw as { _hub_id?: string };
      if (m._hub_id !== activeHubIdRef.current) return;
      onVoiceMovePush(raw);
    },
    onIdentityEvent: (e, hubId) => onIdentitySocketEvent(e, hubId),
    // Whichever hub is open: it names the room.
    onVoiceKicked: (raw) => onVoiceKickedPush(raw),
    onVoiceState: (raw) => {
      const m = raw as { _hub_id?: string; type?: string };
      if (m.type === "voice_joined" || m.type === "voice_participant_left") handleVideoMessage(raw as Record<string, unknown>);
      // The answer to our own join also comes while another hub is open.
      if (m._hub_id !== activeHubIdRef.current && m.type !== "voice_joined") return;
      voiceOnVoiceState(raw);
    },
    onTyping: (raw) => {
      receiveTyping(raw as Record<string, unknown>);
    },
    onScreenShare: (raw) => { onScreenShare(raw); },
    onStatusChange: (connected, hubId) => {
      if (!connected && !getSession(hubId)) return;
      onStreamSocket(hubId, connected);
      onDmHubStatus(hubId, connected);
      const hubName = hubsRef.current.find((h) => h.hub_id === hubId)?.hub_name ?? "hub";
      handleStatusChange(hubId, hubName, connected, setAssertiveAnnouncement);
      if (connected) {
        // Entering a hub says how to reach this person: their home hubs.
        void shareHomeHubs();
        // Presence is global: push this device's status to the hub that
        // just (re)connected, but only if the user ever picked one here —
        // a fresh device must not stomp a status set elsewhere.
        const p = myPresenceRef.current;
        if (p.status !== "online" || p.custom) {
          try { sendSetStatusTo(hubId, p.status, p.custom); } catch { /* ws not ready */ }
        }
        // Hub-side whisper opt-out is ephemeral — re-push it on every
        // (re)connect, same reasoning as the presence push above.
        try { getSession(hubId)?.ws?.setWhisperOptout(whisperOptoutRef.current); } catch { /* ws not ready */ }
      }
      if (connected && hubId === unreachableHubIdRef.current) {
        void loadHubDataRef.current();
      } else if (connected && hubId === activeHubIdRef.current) {
        fetchAllUsers().then(setUsers).catch(() => {});
        void loadAlliancesRef.current();
        // What happened while the socket was down never comes over it.
        const open = selectedChannelRef.current;
        if (open) resyncChannel(open.id);
        try { activeSession().ws?.requestStreamList(); } catch {}
        watchViewedRoomRef.current();
        loadVoiceRoster().catch(() => {});
        window.dispatchEvent(new CustomEvent(CHANNEL_ACCESS_CHANGED));
      }
    },
    onError: (raw) => {
      const m = raw as Record<string, unknown>;
      // From the voice socket, which may be another hub's (an alliance
      // visit): the room map shows it, not a toast.
      if (m.context === "voice_position_update") {
        voiceOnVoicePositionRefused();
        return;
      }
      // Said by the share and the camera themselves, on whichever hub they are.
      if (onScreenShare(raw)) return;
      if (m.context === "video_enable") {
        handleVideoMessage(m);
        return;
      }
      if (m._hub_id !== activeHubIdRef.current) return;
      const message = (m.message as string | undefined) ?? i18n.t("errors.hub_error");
      showHubError(message);
    },
    onDmMemberChanged,
    onDmDeliveryFailed,
    onPin: (raw) => {
      const m = raw as Record<string, unknown>;
      if (m._hub_id !== activeHubIdRef.current) return;
      window.dispatchEvent(new CustomEvent(PINS_CHANGED, { detail: m.channel_id }));
    },
    onPoll: (raw) => {
      const m = raw as Record<string, unknown>;
      if (m._hub_id !== activeHubIdRef.current) return;
      window.dispatchEvent(new CustomEvent(m.type === "poll_deleted" ? POLL_DELETED : POLL_VOTES, { detail: raw }));
    },
    onSoundboardPlayed: (raw) => {
      const m = raw as Record<string, unknown>;
      if (m._hub_id !== activeHubIdRef.current) return;
      receiveSoundboardPlayed(raw);
    },
    onReauthNeeded: (hubId) => {
      // The socket asks on every failed retry past its threshold, and its
      // backoff can be shorter than a handshake takes — without this guard a
      // flapping connection stacks re-auths, each one closing the socket the
      // one before it just opened.
      if (reauthInFlight.current.has(hubId) || refusedRetry.current.has(hubId)) return;
      reauthInFlight.current.add(hubId);
      reauthorizeHub(hubId, stableHandlersRef.current).then(() => {
        if (hubId === activeHubIdRef.current) void loadHubDataRef.current();
      }).catch((e) => {
        if (e instanceof HubApiError && classifyHubRefusal(e.status, e.message)) {
          stableHandlersRef.current.onRefused?.(hubId);
          if (hubId === activeHubIdRef.current) void loadHubDataRef.current();
          return;
        }
        // Not fatal: a reconnecting socket asks again by itself. One the hub
        // ended never does, and this attempt can fail for a passing reason (a
        // reload while banned signs in several times at once and meets 429).
        console.warn(`[ws] re-auth with ${hubId} failed, will retry:`, e);
        if (!getSession(hubId)?.ws?.isRetrying()) stableHandlersRef.current.onRefused?.(hubId);
      }).finally(() => {
        reauthInFlight.current.delete(hubId);
      });
    },
    onRefused: (hubId) => {
      if (!getSession(hubId)) return;
      clearTimeout(refusedRetry.current.get(hubId));
      refusedRetry.current.set(hubId, setTimeout(() => {
        refusedRetry.current.delete(hubId);
        // Removed, or let back in by an invite, while this was waiting.
        const s = getSession(hubId);
        if (s && !s.ws?.isOpen()) stableHandlersRef.current.onReauthNeeded?.(hubId);
      }, REFUSED_RETRY_MS));
    },
    onChannelsUpdated: (hubId) => {
      if (hubId !== activeHubIdRef.current) return;
      window.dispatchEvent(new CustomEvent(CHANNEL_ACCESS_CHANGED));
      listChannels().then((list) => {
        setChannels(list);
      }).catch(() => {});
      void loadAlliancesRef.current();
    },
    onChannelMembersChanged: (channelId, hubId) => {
      if (hubId !== activeHubIdRef.current) return;
      window.dispatchEvent(new CustomEvent(CHANNEL_MEMBERS_CHANGED, { detail: channelId }));
    },
    onChannelResync: (channelId, hubId) => {
      if (hubId === activeHubIdRef.current) resyncChannel(channelId);
    },
    onLagged: (hubId) => {
      if (hubId !== activeHubIdRef.current) return;
      // An unknown number of events of any kind was dropped — resync the
      // event-maintained state that has no other healing path: channels,
      // the member roster (presence), and who's in which voice channel.
      listChannels().then(setChannels).catch(() => {});
      fetchAllUsers().then(setUsers).catch(() => {});
      loadVoiceRoster().catch(() => {});
      void loadAlliancesRef.current();
      const open = selectedChannelRef.current;
      if (open) resyncChannel(open.id);
    },
    onRolesUpdated: (hubId) => {
      if (hubId === activeHubIdRef.current) onRolesChanged();
    },
    onHubUpdated: (hubId) => {
      refreshHubInfo(hubId).then((info) => {
        if (!info) return;
        setHubs(listHubs());
        if (hubId === activeHubIdRef.current) setActiveHubTimezone(info.timezone);
      }).catch(() => {});
    },
    onMemberOnline: (publicKey, hubId) => {
      if (hubId !== activeHubIdRef.current) return;
      setUsers((prev) => {
        const known = prev.some((u) => u.public_key === publicKey);
        // A member we've never seen (joined after our initial /users load)
        // isn't in the list yet — refetch so they appear live (and resolve
        // to their name in the member list, message authors, video tiles).
        // Stamp them online in the merged result: the snapshot can race
        // their presence registration and say offline, and no further
        // member_online would arrive to correct it.
        if (!known) {
          fetchAllUsers().then((list) =>
            setUsers(list.map((u) => u.public_key === publicKey ? { ...u, online: true } : u)),
          ).catch(() => {});
          return prev;
        }
        return prev.map((u) => u.public_key === publicKey ? { ...u, online: true } : u);
      });
    },
    onMemberOffline: (publicKey, hubId, left) => {
      if (hubId !== activeHubIdRef.current) return;
      setUsers((prev) => left
        ? prev.filter((u) => u.public_key !== publicKey)
        : prev.map((u) => u.public_key === publicKey ? { ...u, online: false } : u));
    },
    onMemberUpdated: (publicKey, displayName, avatar, nameColor, hubId, crest) => {
      if (hubId !== activeHubIdRef.current) return;
      // Update the member's name/avatar in place so the member list and every
      // message author (names resolve from this map) refresh live. If we've
      // never seen them, refetch so they appear.
      setUsers((prev) => {
        if (!prev.some((u) => u.public_key === publicKey)) {
          fetchAllUsers().then(setUsers).catch(() => {});
          return prev;
        }
        return prev.map((u) =>
          u.public_key === publicKey
            ? { ...u, display_name: displayName, avatar, name_color: nameColor, ...(crest !== undefined ? { crest: crest ?? undefined } : {}) }
            : u,
        );
      });
    },
    onMemberStatus: (publicKey, status, custom, hubId) => {
      if (hubId !== activeHubIdRef.current) return;
      setUsers((prev) =>
        prev.map((u) =>
          u.public_key === publicKey ? { ...u, status, status_custom: custom } : u,
        ),
      );
    },
    onVoiceZoneState: (raw) => {
      const m = raw as { _hub_id?: string };
      if (m._hub_id !== activeHubIdRef.current) return;
      voiceOnVoiceZoneState(raw);
    },
    onVoiceZoneCreated: (raw) => {
      const m = raw as { _hub_id?: string };
      if (m._hub_id !== activeHubIdRef.current) return;
      voiceOnVoiceZoneCreated(raw);
    },
    onVoiceZoneDestroyed: (raw) => {
      const m = raw as { _hub_id?: string };
      if (m._hub_id !== activeHubIdRef.current) return;
      voiceOnVoiceZoneDestroyed(raw);
    },
    onVoicePositionUpdated: (raw) => {
      const m = raw as { _hub_id?: string };
      if (m._hub_id !== activeHubIdRef.current) return;
      voiceOnVoicePositionUpdated(raw);
    },
    onAppEvent: (raw) => {
      const m = raw as Record<string, unknown>;
      if (m._hub_id !== activeHubIdRef.current) return;
      const type = m.type as string;
      if (type === "app_launch") {
        const ev = m as unknown as AppLaunchEvent;
        setActiveApps((prev) => new Map(prev).set(appSessionKey(ev.app_id, ev.channel_id), ev));
      } else if (type === "app_open") {
        const ev = m as unknown as AppOpenEvent;
        if (!takeAppJoin(ev.app_id, ev.channel_id)) return;
        const hubUrl = hubsRef.current.find((h) => h.hub_id === activeHubIdRef.current)?.hub_url ?? "";
        setActiveOpenApp({ event: ev, hubUrl });
      } else if (type === "app_close") {
        const ev = m as unknown as AppCloseEvent;
        setActiveApps((prev) => {
          const next = new Map(prev);
          next.delete(appSessionKey(ev.app_id, ev.channel_id));
          return next;
        });
        setActiveOpenApp((prev) =>
          prev?.event.app_id === ev.app_id && prev.event.channel_id === ev.channel_id ? null : prev);
      }
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  stableHandlersRef.current = stableHandlers;

  return { stableHandlers, stableHandlersRef };
}
