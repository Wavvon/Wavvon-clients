import { useEffect, useRef, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { formatPubkey } from "@wavvon/core";
import { listenerScope } from "../utils/listenerScope";
import type { DmMessage, VoiceParticipant, Conversation, User, AppLaunchEvent, AppOpenEvent, AppCloseEvent, PresenceStatus } from "../types";
import i18n from "@wavvon/i18n";
import { forgetVisit, isVisit } from "../utils/allianceVisit";
import { leavingHubs } from "./useHubLifecycle";

export interface WsHandlersParams {
  activeHubIdRef: RefObject<string | null>;
  publicKeyRef: RefObject<string | null>;
  selectedChannelIdRef: RefObject<string | null>;
  selectedConversationIdRef: RefObject<string | null>;
  users: User[];
  setUsers: React.Dispatch<React.SetStateAction<User[]>>;
  myPresenceRef: RefObject<{ status: PresenceStatus; custom: string | null }>;
  /// Current whisper receive opt-out, re-pushed on every (re)connect.
  whisperOptoutRef: RefObject<boolean>;
  onVoiceMove: (raw: unknown) => void;
  onVoiceKicked: (raw: unknown) => void;
  setHubConnected: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setAssertiveAnnouncement: (msg: string) => void;
  setToast: (msg: string) => void;
  setTyping: (scopeId: string, pubkey: string, name: string) => void;
  clearTyping: (scopeId: string, pubkey: string) => void;
  setDmTyping: (scopeId: string, pubkey: string, name: string) => void;
  clearDmTyping: (scopeId: string, pubkey: string) => void;
  onDmEvent: (conversationId: string, msg: DmMessage) => void;
  onDmDeliveryFailed: (conversationId: string) => void;
  onDmMemberChanged: (payload: {
    hub_id: string;
    conversation_id: string;
    added: string[];
    removed: string[];
  }) => void;
  onHubReconnected: (hubId: string) => void;
  scheduleReconnect: (hubId: string) => void;
  cancelAllReconnectTimers: () => void;
  onVoiceJoined: (channelId: string, participants: VoiceParticipant[], maySpeak: boolean, hubId: string) => void;
  onParticipantJoined: (channelId: string, participant: VoiceParticipant) => void;
  onParticipantLeft: (channelId: string, pubkey: string) => VoiceParticipant | undefined;
  onMicLevel: (level: number) => void;
  onHubErrorVoiceJoin: () => Promise<void>;
  /** The hub the voice room is on, or the visit to it. */
  voiceLinkIdRef: RefObject<string | null>;
  /** The visit the room was on ended for good. */
  onVoiceVisitLost: () => void;
  onChannelMembersChanged: (channelId: string) => void;
  /** The hub could not say what a channel missed. */
  onChannelResync: (channelId: string) => void;
  announceVoice: (msg: string) => void;
  hubs: { hub_id: string; hub_name: string; hub_url: string }[];
  channelsRef: RefObject<{ id: string; name: string }[]>;
  onBotAppLaunch: (event: AppLaunchEvent) => void;
  onBotAppOpen: (event: AppOpenEvent, hubUrl: string) => void;
  onBotAppClose: (event: AppCloseEvent) => void;
  /// The hub's channel list changed (`channels_updated`).
  onChannelsChanged: () => void;
  /// Hub branding/settings changed (`hub_updated`) — name, icon, timezone.
  onHubBrandingChanged: () => void;
  /// Roles changed (`roles_updated`): the list, or who holds one.
  onRolesChanged: () => void;
  /// A `soundboard_played` payload, forwarded raw to the shared chip hook.
  onSoundboardPlayed: (raw: unknown) => void;
  /// Signing in to this hub again was refused (a ban, a removed key): its
  /// data is read again, so the refusal screen comes up at once (#922).
  onSessionLost: (hubId: string) => void;
}

export function useWsHandlers({
  activeHubIdRef,
  voiceLinkIdRef,
  onVoiceVisitLost,
  publicKeyRef,
  selectedChannelIdRef,
  selectedConversationIdRef,
  users,
  setUsers,
  myPresenceRef,
  whisperOptoutRef,
  setHubConnected,
  setAssertiveAnnouncement,
  setToast,
  setTyping,
  clearTyping,
  setDmTyping,
  clearDmTyping,
  onDmEvent,
  onDmMemberChanged,
  onDmDeliveryFailed,
  onHubReconnected,
  scheduleReconnect,
  cancelAllReconnectTimers,
  onVoiceJoined,
  onParticipantJoined,
  onParticipantLeft,
  onMicLevel,
  onHubErrorVoiceJoin,
  announceVoice,
  hubs,
  channelsRef,
  onBotAppLaunch,
  onBotAppOpen,
  onBotAppClose,
  onVoiceMove,
  onVoiceKicked,
  onChannelsChanged,
  onHubBrandingChanged,
  onRolesChanged,
  onSoundboardPlayed,
  onSessionLost,
  onChannelMembersChanged,
  onChannelResync,
}: WsHandlersParams) {
  // The listeners are registered once: they read the hub list through a ref,
  // or a reconnect would name the hubs as they were at mount.
  const hubsRef = useRef(hubs);
  hubsRef.current = hubs;
  useEffect(() => {
    const scope = listenerScope();
    const isVoiceHub = (hubId: string) => hubId === activeHubIdRef.current || isVisit(hubId);
    // An ally's room is told twice, by its own hub and by ours.
    const announces = (hubId: string) =>
      isVisit(hubId) || !voiceLinkIdRef.current || !isVisit(voiceLinkIdRef.current);

    (async () => {
      scope.add(
        listen<{ hub_id: string; connected: boolean }>(
          "hub-ws-status",
          (event) => {
            const { hub_id, connected } = event.payload;
            // Not a hub the user joined: nothing to announce or reconnect.
            if (isVisit(hub_id)) {
              setHubConnected((prev) => (prev[hub_id] === connected ? prev : { ...prev, [hub_id]: connected }));
              return;
            }
            if (connected) leavingHubs.delete(hub_id);
            else if (leavingHubs.has(hub_id)) return;
            setHubConnected((prev) => {
              const was = prev[hub_id];
              const next = { ...prev, [hub_id]: connected };
              if (hub_id === activeHubIdRef.current) {
                const hubName = hubsRef.current.find((h) => h.hub_id === hub_id)?.hub_name ?? "hub";
                if (connected && was === false) {
                  setToast(i18n.t("toast.reconnected"));
                  setAssertiveAnnouncement(i18n.t("toast.reconnected_announce", { hub: hubName }));
                } else if (!connected && was !== false) {
                  setAssertiveAnnouncement(i18n.t("toast.disconnected_announce", { hub: hubName }));
                }
              }
              return next;
            });
            if (connected) {
              // Presence is global: push this device's status to the hub that
              // just (re)connected, but only if the user ever picked one here —
              // a fresh device must not stomp a status set elsewhere.
              const p = myPresenceRef.current;
              if (p && (p.status !== "online" || p.custom)) {
                invoke("send_hub_ws_raw_to", {
                  hubId: hub_id,
                  payload: JSON.stringify({ type: "set_status", status: p.status, custom: p.custom }),
                }).catch(() => { /* session raced away */ });
              }
              // Whisper opt-out is held per-connection by the hub, so a
              // reconnect silently re-opts us in unless it is re-sent — same
              // reasoning as the presence push above.
              if (whisperOptoutRef.current) {
                invoke("send_hub_ws_raw_to", {
                  hubId: hub_id,
                  payload: JSON.stringify({ type: "voice_whisper_optout", enabled: true }),
                }).catch(() => { /* session raced away */ });
              }
              // Presence changes during the gap arrived as events we never saw.
              if (hub_id === activeHubIdRef.current) {
                invoke<User[]>("list_users").then(setUsers).catch(() => {});
              }
              onHubReconnected(hub_id);
            } else {
              scheduleReconnect(hub_id);
            }
          }
        )
      );

      // Four hub events desktop modelled nowhere until 2026-08-08 — they were
      // swallowed by the WS enum's catch-all arm, so desktop showed a stale
      // hub name, a stale channel list, stale member names/avatars and no
      // soundboard attribution while web handled all four.
      scope.add(
        listen<{ hub_id: string }>("hub-updated", (event) => {
          if (event.payload.hub_id !== activeHubIdRef.current) return;
          onHubBrandingChanged();
        })
      );

      scope.add(
        listen<{ hub_id: string }>("channels-updated", (event) => {
          if (event.payload.hub_id !== activeHubIdRef.current) return;
          onChannelsChanged();
        })
      );

      scope.add(
        listen<{ hub_id: string; channel_id: string }>("channel-members-changed", (event) => {
          if (event.payload.hub_id === activeHubIdRef.current) onChannelMembersChanged(event.payload.channel_id);
        })
      );

      scope.add(
        listen<{ hub_id: string; channel_id: string }>("channel-resync", (event) => {
          if (event.payload.hub_id === activeHubIdRef.current) onChannelResync(event.payload.channel_id);
        })
      );

      scope.add(
        listen<string>("visit-closed", (event) => {
          forgetVisit(event.payload);
          if (event.payload === voiceLinkIdRef.current) onVoiceVisitLost();
        })
      );

      scope.add(
        listen<{ hub_id: string }>("roles-updated", (event) => {
          if (event.payload.hub_id !== activeHubIdRef.current) return;
          onRolesChanged();
        })
      );

      scope.add(
        listen<{
          hub_id: string;
          public_key: string;
          display_name: string | null;
          avatar: string | null;
          name_color: string | null;
          /** Absent from a hub that does not send it: keep the crest as it was. */
          crest?: User["crest"] | null;
        }>("member-updated", (event) => {
          const p = event.payload;
          if (p.hub_id !== activeHubIdRef.current) return;
          // Patch in place so the member list and every message author (names
          // resolve from this map) refresh live. A member we've never seen
          // means our roster predates them — refetch so they appear.
          setUsers((prev) => {
            if (!prev.some((u) => u.public_key === p.public_key)) {
              invoke<User[]>("list_users").then(setUsers).catch(() => {});
              return prev;
            }
            return prev.map((u) =>
              u.public_key === p.public_key
                ? {
                    ...u,
                    display_name: p.display_name,
                    avatar: p.avatar,
                    name_color: p.name_color,
                    ...(p.crest !== undefined ? { crest: p.crest ?? undefined } : {}),
                  }
                : u,
            );
          });
        })
      );

      scope.add(
        listen<{ hub_id: string; public_key: string; online: boolean; left?: boolean }>("member-presence", (event) => {
          const p = event.payload;
          if (p.hub_id !== activeHubIdRef.current) return;
          if (p.left) {
            setUsers((prev) => prev.filter((u) => u.public_key !== p.public_key));
            return;
          }
          setUsers((prev) => {
            // A member who joined after our roster load is not in it yet:
            // refetch, and stamp them online, since the snapshot can race
            // their presence registration and no further event would fix it.
            if (!prev.some((u) => u.public_key === p.public_key)) {
              if (!p.online) return prev;
              invoke<User[]>("list_users")
                .then((list) => setUsers(list.map((u) => u.public_key === p.public_key ? { ...u, online: p.online } : u)))
                .catch(() => {});
              return prev;
            }
            return prev.map((u) => u.public_key === p.public_key ? { ...u, online: p.online } : u);
          });
        })
      );

      scope.add(
        listen<{ hub_id: string }>("hub-lagged", (event) => {
          if (event.payload.hub_id !== activeHubIdRef.current) return;
          // Events of any kind were dropped: resync what only events keep
          // current. Voice participants are polled already.
          onChannelsChanged();
          if (selectedChannelIdRef.current) onChannelResync(selectedChannelIdRef.current);
          invoke<User[]>("list_users").then(setUsers).catch(() => {});
        })
      );

      scope.add(
        listen<{ hub_id: string }>("soundboard-played", (event) => {
          if (event.payload.hub_id !== activeHubIdRef.current) return;
          onSoundboardPlayed(event.payload);
        })
      );

      scope.add(
        listen<{ hub_id: string; public_key: string; status: string | null; custom: string | null }>(
          "member-status",
          (event) => {
            if (event.payload.hub_id !== activeHubIdRef.current) return;
            setUsers((prev) =>
              prev.map((u) =>
                u.public_key === event.payload.public_key
                  ? { ...u, status: event.payload.status, status_custom: event.payload.custom }
                  : u,
              ),
            );
          }
        )
      );

      scope.add(
        listen<{ hub_id: string; channel_id: string }>("voice-kicked", (event) => {
          // Whichever hub is open: it names the room.
          onVoiceKicked(event.payload);
        })
      );

      scope.add(
        listen<{
          hub_id: string;
          target_channel_id?: string;
          target_channel_name?: string;
          source_channel_id?: string | null;
          event_id?: string | null;
          auto?: boolean;
        }>("voice-move", (event) => {
          if (event.payload.hub_id !== activeHubIdRef.current) return;
          onVoiceMove(event.payload);
        })
      );

      // What they were writing has arrived.
      scope.add(
        listen<{ channel_id: string; message: { sender: string } }>("chat-message", (event) => {
          clearTyping(event.payload.channel_id, event.payload.message.sender);
        })
      );

      scope.add(
        listen<{ conversation_id: string; sender: string }>("dm", (event) => {
          clearDmTyping(event.payload.conversation_id, event.payload.sender);
        })
      );

      scope.add(
        listen<{
          hub_id: string;
          conversation_id: string;
          sender: string;
          sender_name: string | null;
          typing: boolean;
        }>("dm-typing", (event) => {
          if (event.payload.conversation_id !== selectedConversationIdRef.current) return;
          if (event.payload.sender === publicKeyRef.current) return;
          const name = event.payload.sender_name || formatPubkey(event.payload.sender);
          if (event.payload.typing) {
            setDmTyping(event.payload.conversation_id, event.payload.sender, name);
          } else {
            clearDmTyping(event.payload.conversation_id, event.payload.sender);
          }
        })
      );

      scope.add(
        listen<{
          hub_id: string;
          conversation_id: string;
          added: string[];
          removed: string[];
        }>("dm-member-changed", (event) => {
          onDmMemberChanged(event.payload);
        })
      );

      scope.add(
        listen<{ conversation_id: string }>("dm-delivery-failed", (event) => {
          onDmDeliveryFailed(event.payload.conversation_id);
        })
      );

      scope.add(
        listen<{
          hub_id: string;
          channel_id: string;
          public_key: string;
          display_name: string | null;
          typing: boolean;
        }>("chat-typing", (event) => {
          if (event.payload.hub_id !== activeHubIdRef.current) return;
          if (event.payload.channel_id !== selectedChannelIdRef.current) return;
          if (event.payload.public_key === publicKeyRef.current) return;
          const name = event.payload.display_name || formatPubkey(event.payload.public_key);
          if (event.payload.typing) {
            setTyping(event.payload.channel_id, event.payload.public_key, name);
          } else {
            clearTyping(event.payload.channel_id, event.payload.public_key);
          }
        })
      );

      scope.add(
        listen<{
          hub_id: string;
          channel_id: string;
          participants: VoiceParticipant[];
          may_speak: boolean;
        }>("voice-joined", (event) => {
          // Only our own join answers this, and after a drop it may come while
          // another hub is open.
          onVoiceJoined(event.payload.channel_id, event.payload.participants, event.payload.may_speak, event.payload.hub_id);
          if (!isVoiceHub(event.payload.hub_id)) return;
          const channelName = channelsRef.current.find((c) => c.id === event.payload.channel_id)?.name ?? event.payload.channel_id;
          const others = event.payload.participants.filter((p) => p.public_key !== publicKeyRef.current);
          if (others.length === 0) {
            setAssertiveAnnouncement(`Joined voice in ${channelName}.`);
          } else {
            const names = others.map((p) => p.display_name || formatPubkey(p.public_key)).join(", ");
            setAssertiveAnnouncement(`Joined voice in ${channelName} with ${others.length} other ${others.length === 1 ? "participant" : "participants"}: ${names}`);
          }
        })
      );

      scope.add(
        listen<{ hub_id: string; channel_id: string; participant: VoiceParticipant }>(
          "voice-participant-joined",
          (event) => {
            if (!isVoiceHub(event.payload.hub_id)) return;
            onParticipantJoined(event.payload.channel_id, event.payload.participant);
            if (event.payload.participant.public_key !== publicKeyRef.current && announces(event.payload.hub_id)) {
              const name = event.payload.participant.display_name || formatPubkey(event.payload.participant.public_key);
              announceVoice(i18n.t("voice.announce.joined", { name }));
            }
          }
        )
      );

      scope.add(
        listen<{ hub_id: string; channel_id: string; public_key: string }>(
          "voice-participant-left",
          (event) => {
            if (!isVoiceHub(event.payload.hub_id)) return;
            const left = onParticipantLeft(event.payload.channel_id, event.payload.public_key);
            if (event.payload.public_key !== publicKeyRef.current && announces(event.payload.hub_id)) {
              const name = left?.display_name || formatPubkey(event.payload.public_key);
              announceVoice(i18n.t("voice.announce.left", { name }));
            }
          }
        )
      );

      scope.add(
        listen<number>("mic-level", (event) => {
          onMicLevel(event.payload);
        })
      );

      scope.add(
        listen<{ hub_id: string; context: string; message: string }>(
          "hub-error",
          async (event) => {
            // A room that failed is ours whichever hub is open.
            const roomFailed = event.payload.context === "voice_join" || event.payload.context === "voice_lost";
            if (!isVoiceHub(event.payload.hub_id) && !roomFailed) return;
            // A refused room-map move is shown on the map (useVoice).
            if (event.payload.context === "voice_position_update") return;
            setToast(event.payload.message || i18n.t("voice.connection_lost"));
            if (roomFailed) {
              await onHubErrorVoiceJoin();
            }
          }
        )
      );

      scope.add(
        listen<DmMessage & { hub_id: string; conversation_id: string }>("dm", (event) => {
          const { conversation_id, hub_id: _, ...msg } = event.payload;
          onDmEvent(conversation_id, msg);
        })
      );

      scope.add(
        listen<{ hub_id: string; hub_name: string }>("hub-session-lost", async (event) => {
          const { hub_id, hub_name } = event.payload;
          onSessionLost(hub_id);
          setToast(i18n.t("toast.session_lost", { hub: hub_name }));
        })
      );

      scope.add(
        listen<AppLaunchEvent & { hub_id: string }>("app-launch", (event) => {
          if (event.payload.hub_id !== activeHubIdRef.current) return;
          const { hub_id: _hub_id, ...ev } = event.payload;
          onBotAppLaunch(ev as AppLaunchEvent);
        })
      );

      scope.add(
        listen<AppOpenEvent & { hub_id: string }>("app-open", (event) => {
          if (event.payload.hub_id !== activeHubIdRef.current) return;
          const hubId = event.payload.hub_id;
          const hubUrl = hubsRef.current.find((h) => h.hub_id === hubId)?.hub_url ?? "";
          const { hub_id: _hub_id, ...ev } = event.payload;
          onBotAppOpen(ev as AppOpenEvent, hubUrl);
        })
      );

      scope.add(
        listen<AppCloseEvent & { hub_id: string }>("app-close", (event) => {
          if (event.payload.hub_id !== activeHubIdRef.current) return;
          const { hub_id: _hub_id, ...ev } = event.payload;
          onBotAppClose(ev as AppCloseEvent);
        })
      );
    })();

    return () => {
      scope.close();
      cancelAllReconnectTimers();
    };
  }, []);
}
