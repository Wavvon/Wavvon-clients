import type { ClientMessage, EventStream, RawClientMessage, RttStats, WsEvent } from "@wavvon/sdk";
import { clientForToken } from "./hubClients";
import type { User } from "@wavvon/ui";
import { absoluteCrest } from "@wavvon/ui";

/** How often to probe. Two seconds keeps the readout feeling live without
 *  making the measurement itself part of the traffic it measures. */
const PING_INTERVAL_MS = 2000;

/** A socket that has not come back this long asks the app for a fresh look at
 *  the session: the hub may have been reinstalled under the same address, or
 *  have removed us. The SDK already renews the token itself on every attempt. */
const REAUTH_AFTER_MS = 8000;

export interface WsHandlers {
  onMessage?: (m: object) => void;
  onDm?: (m: object) => void;
  onDmMemberChanged?: (e: object) => void;
  onDmDeliveryFailed?: (e: object) => void;
  onTyping?: (e: object) => void;
  onVoiceState?: (e: object) => void;
  onVideo?: (e: object) => void;
  onWhisper?: (e: object) => void;
  onVoiceZoneCreated?: (e: object) => void;
  onVoiceZoneDestroyed?: (e: object) => void;
  onVoicePositionUpdated?: (e: object) => void;
  onVoiceZoneState?: (e: object) => void;
  onScreenShare?: (e: object) => void;
  onStatusChange?: (connected: boolean, hubId: string) => void;
  onPin?: (e: object) => void;
  onPoll?: (e: object) => void;
  onSoundboardPlayed?: (e: object) => void;
  onError?: (e: object) => void;
  onReauthNeeded?: (hubId: string) => void;
  /** The hub turned this identity away (a ban, a kick, an invite needed). */
  onRefused?: (hubId: string) => void;
  onChannelsUpdated?: (hubId: string) => void;
  /** The hub dropped events for this socket (broadcast lag) — resync. */
  onLagged?: (hubId: string) => void;
  /** Hub name/icon/settings changed (e.g. a rename via hub admin). */
  onHubUpdated?: (hubId: string) => void;
  /** Roles changed on the hub (the list, or who holds one). */
  onRolesUpdated?: (hubId: string) => void;
  onMemberOnline?: (publicKey: string, hubId: string) => void;
  /** `left`: no longer a member (left, kicked or banned). */
  onMemberOffline?: (publicKey: string, hubId: string, left: boolean) => void;
  onMemberUpdated?: (
    publicKey: string,
    displayName: string | null,
    avatar: string | null,
    nameColor: string | null,
    hubId: string,
    /** The worn crest: null when taken off, undefined from a hub that does not send it (keep it as it was). */
    crest?: User["crest"] | null,
  ) => void;
  /** Presence status changed: status is null (online), "away", or "dnd". */
  onMemberStatus?: (
    publicKey: string,
    status: string | null,
    custom: string | null,
    hubId: string,
  ) => void;
  onAppEvent?: (e: object) => void;
  /** Who can read a shared channel, or how they appear in it, changed. */
  onChannelMembersChanged?: (channelId: string, hubId: string) => void;
  /** The hub cannot say what was missed in a channel: read it again. */
  onChannelResync?: (channelId: string, hubId: string) => void;
  /** Hub-pushed voice_move (events.md §7.1) — targeted-by-pubkey, like whisper. */
  onVoiceMove?: (e: object) => void;
  /** The hub dropped us from a voice room (`voice.kick`); it has already removed us. */
  onVoiceKicked?: (e: object) => void;
  /** The identity layer: a chain moved, a recovery was opened, a friend's
   *  approval is asked, a device list changed. The device layer also reads
   *  these straight off the stream. */
  onIdentityEvent?: (e: { type: string } & Record<string, unknown>, hubId: string) => void;
}

// Frames the hub sends that this client has no use for here. The voice key
// exchange and the WebRTC answer belong to the room (the SDK), which listens to
// this same socket. Anything the SDK does not know at all is reported, never
// dropped quietly.
const IGNORED: ReadonlySet<string> = new Set([
  "voice_key_received", "voice_key_request", "voice_rtc_answer",
  "hello", "hub_event", "replay_complete", "replay_unavailable",
  "webhook_disabled", "mini_app_message",
]);

/**
 * The app's view of one hub's socket: the SDK's EventStream (reconnect with
 * backoff, token renewal, ticket-or-token, RTT probes) with its frames fanned
 * out to the app's handler names.
 */
export class HubWebSocket {
  private stream: EventStream | null = null;
  private ready: Promise<EventStream | null>;
  private closed = false;
  private connected: boolean | null = null;
  private reauthTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private hub_url: string,
    token: string,
    private hub_id: string,
    private handlers: WsHandlers,
  ) {
    this.ready = clientForToken(hub_url, token)
      .then((client) => this.attach(client.connect({ pingIntervalMs: PING_INTERVAL_MS })))
      .catch((e: unknown) => {
        console.error(`[ws] cannot open the socket for ${hub_id}:`, e);
        this.handlers.onStatusChange?.(false, hub_id);
        return null;
      });
  }

  private attach(stream: EventStream): EventStream {
    if (this.closed) {
      stream.close();
      return stream;
    }
    this.stream = stream;
    stream.on("*", (ev) => this.dispatch(ev));
    stream.onStateChange((state) => {
      const up = state === "open";
      if (up !== this.connected) {
        this.connected = up;
        this.handlers.onStatusChange?.(up, this.hub_id);
      }
      this.stopReauthTimer();
      if (state === "reconnecting") {
        this.reauthTimer = setInterval(() => this.handlers.onReauthNeeded?.(this.hub_id), REAUTH_AFTER_MS);
      } else if (state === "closed" && stream.endedBy && !this.closed) {
        this.handlers.onReauthNeeded?.(this.hub_id);
      }
    });
    return stream;
  }

  private stopReauthTimer(): void {
    if (this.reauthTimer !== null) clearInterval(this.reauthTimer);
    this.reauthTimer = null;
  }

  private dispatch(ev: WsEvent): void {
    if (ev.type === "unknown") {
      console.warn(`[ws] unknown frame "${ev.rawType}" from ${this.hub_id}`, ev.raw);
      return;
    }
    const tagged = { ...ev, _hub_id: this.hub_id } as Record<string, unknown>;
    const type = ev.type as string;
    const h = this.handlers;
    if (type === "message" || type === "message_edited" || type === "message_deleted" || type === "reactions_updated" || type === "forum_event") {
      h.onMessage?.(tagged);
    } else if (type === "dm") {
      h.onDm?.(tagged);
    } else if (type === "dm_delivery_failed") {
      h.onDmDeliveryFailed?.(tagged);
    } else if (type === "dm_member_changed") {
      h.onDmMemberChanged?.(tagged);
    } else if (type === "typing" || type === "dm_typing") {
      h.onTyping?.(tagged);
    } else if (type === "voice_whisper_started" || type === "voice_whisper_stopped") {
      h.onWhisper?.(tagged);
    } else if (
      type === "video_participant_enabled" || type === "video_participant_disabled" || type === "video_participants" ||
      type === "video_request_in" || type === "video_offer_in" || type === "video_answer_in" || type === "video_ice_in"
    ) {
      h.onVideo?.(tagged);
    } else if (
      type === "voice_joined" || type === "voice_participant_joined" || type === "voice_participant_left" ||
      type === "voice_participant_speaking" || type === "voice_participant_self_state" || type === "voice_roster_update" ||
      type === "voice_hands" || type === "voice_pins" || type === "voice_talk_granted"
    ) {
      h.onVoiceState?.(tagged);
    } else if (
      type === "screen_share_started" || type === "screen_share_stopped" ||
      type === "hub_streams" ||
      type === "stream_publish_answer" || type === "stream_view_answer" || type === "stream_rtc_error"
    ) {
      h.onScreenShare?.(tagged);
    } else if (type === "message_pinned" || type === "message_unpinned") {
      h.onPin?.(tagged);
    } else if (type === "poll_vote_updated" || type === "poll_deleted") {
      h.onPoll?.(tagged);
    } else if (type === "soundboard_played") {
      h.onSoundboardPlayed?.(tagged);
    } else if (type === "error") {
      h.onError?.(tagged);
    } else if (type === "lagged") {
      // The hub dropped an unknown number of events of ANY kind for this
      // socket (broadcast buffer overflow) — full resync, not just channels.
      h.onLagged?.(this.hub_id);
    } else if (type === "channels_updated" || type === "access_changed") {
      h.onChannelsUpdated?.(this.hub_id);
    } else if (type === "channel_members_changed") {
      h.onChannelMembersChanged?.(tagged.channel_id as string, this.hub_id);
    } else if (type === "channel_resync") {
      h.onChannelResync?.(tagged.channel_id as string, this.hub_id);
    } else if (type === "hub_updated") {
      h.onHubUpdated?.(this.hub_id);
    } else if (type === "roles_updated") {
      h.onRolesUpdated?.(this.hub_id);
    } else if (type === "member_online") {
      h.onMemberOnline?.(tagged.public_key as string, this.hub_id);
    } else if (type === "member_offline") {
      h.onMemberOffline?.(tagged.public_key as string, this.hub_id, tagged.left === true);
    } else if (type === "member_updated") {
      h.onMemberUpdated?.(
        tagged.public_key as string,
        (tagged.display_name as string | null) ?? null,
        (tagged.avatar as string | null) ?? null,
        (tagged.name_color as string | null) ?? null,
        this.hub_id,
        // A cached crest image is a path on the hub, as on /users.
        "crest" in tagged ? (absoluteCrest({ crest: (tagged.crest as User["crest"]) ?? null }, this.hub_url).crest ?? null) : undefined,
      );
    } else if (type === "member_status") {
      h.onMemberStatus?.(
        tagged.public_key as string,
        (tagged.status as string | null) ?? null,
        (tagged.custom as string | null) ?? null,
        this.hub_id,
      );
    } else if (type === "app_launch" || type === "app_open" || type === "app_close") {
      h.onAppEvent?.(tagged);
    } else if (type === "voice_zone_created") {
      h.onVoiceZoneCreated?.(tagged);
    } else if (type === "voice_zone_destroyed") {
      h.onVoiceZoneDestroyed?.(tagged);
    } else if (type === "voice_position_updated") {
      h.onVoicePositionUpdated?.(tagged);
    } else if (type === "voice_zone_state") {
      h.onVoiceZoneState?.(tagged);
    } else if (type === "voice_move") {
      h.onVoiceMove?.(tagged);
    } else if (type === "voice_kicked") {
      h.onVoiceKicked?.(tagged);
    } else if (
      type === "identity_control_changed" || type === "identity_recovery_requested"
      || type === "recovery_approval_requested" || type === "dm_devices_changed"
      || type === "recovery_admin_decision_needed"
    ) {
      h.onIdentityEvent?.(tagged as { type: string } & Record<string, unknown>, this.hub_id);
    } else if (type !== "pong" && !IGNORED.has(type)) {
      console.warn(`[ws] frame "${type}" from ${this.hub_id} has no handler`, ev);
    }
  }

  /** The SDK stream under this socket, for a room that rides it. */
  async eventStream(): Promise<EventStream> {
    const stream = await this.ready;
    if (!stream) throw new Error("WebSocket was never created");
    return stream;
  }

  /** Resolves once this socket is open, rejects if it never gets there.
   *
   * `send` below drops anything handed to it while the socket is still
   * connecting. On the app's own socket that is invisible — it has been open
   * since boot — but a socket opened *in answer to a click* has not connected
   * yet on the next microtask, and the frame goes nowhere silently. That is
   * what alliance voice did: it built a socket to the allied hub and sent
   * `voice_join` immediately, so the join could only ever time out. Anyone
   * opening a socket and sending on it straight away wants this first.
   */
  async whenOpen(timeoutMs = 15_000): Promise<void> {
    const stream = await this.ready;
    if (!stream) throw new Error("WebSocket was never created");
    return stream.whenOpen(timeoutMs);
  }

  /** Frames handed to a socket that is not open are dropped, as they always
   *  were: the hub's own state (subscriptions, presence, whisper opt-out) is
   *  re-pushed on every reconnect by the app's onStatusChange. */
  send(msg: object): void {
    if (this.stream?.state === "open") this.stream.sendRaw(msg as RawClientMessage);
  }

  private sendFrame(msg: ClientMessage): void {
    this.send(msg);
  }

  subscribeChannel(channelId: string): void {
    this.sendFrame({ type: "subscribe", channel_id: channelId });
  }

  unsubscribeChannel(channelId: string): void {
    this.sendFrame({ type: "unsubscribe", channel_id: channelId });
  }

  watchVoice(channelId: string): void {
    this.sendFrame({ type: "voice_watch", channel_id: channelId });
  }

  unwatchVoice(): void {
    this.sendFrame({ type: "voice_unwatch" });
  }

  /** Not the room's own `setSelfState`: that also mutes the room locally, and a
   *  muted member's soundboard still goes out (the worker mixes it over silence). */
  sendVoiceSelfState(channelId: string, muted: boolean, deafened: boolean): void {
    this.sendFrame({ type: "voice_self_state", channel_id: channelId, muted, deafened });
  }

  /** Snapshot of the latency figures. Cheap to call — the UI polls it. */
  connectionStats(): RttStats {
    return this.stream?.connectionStats() ?? { rttMs: null, jitterMs: null, samples: 0 };
  }

  /** Outbound voice loss the relay reported on the last pong, or null. */
  outboundLossPercent(): number | null {
    return this.stream?.outboundLossPercent() ?? null;
  }

  // Whisper start and stop are the room's (`Voice.startWhisper`). The opt-out is
  // not: the hub holds it per connection, before and after any room.
  // Hub-side opt-out state is ephemeral (not persisted across the hub's own
  // reconnects), so callers must re-send this on every WS (re)connect —
  // see App.tsx's onStatusChange, which does exactly that.
  setWhisperOptout(enabled: boolean): void {
    this.sendFrame({ type: "voice_whisper_optout", enabled });
  }

  // --- Voice move (main WS, events.md §7.1) — eventId is present for every
  // staging-panel move (§7.5) and omitted for the Phase-1 right-click primitive.
  sendVoiceMove(targetPubkey: string, targetChannelId: string, eventId?: string): void {
    this.sendFrame({
      type: "voice_move",
      target_pubkey: targetPubkey,
      target_channel_id: targetChannelId,
      ...(eventId ? { event_id: eventId } : {}),
    });
  }

  // --- Hub-streams (cross-channel screen-share discovery) ---
  requestStreamList(): void {
    this.sendFrame({ type: "stream_list" });
  }

  /** Roster removal is WS-authoritative (voice-transport-v2.md): closing the
   *  voice data channel only clears the audio handle, so this is what
   *  actually takes us out of the channel participant list. */
  leaveVoice(channelId: string): void {
    this.sendFrame({ type: "voice_leave", channel_id: channelId });
  }

  isOpen(): boolean {
    return this.stream?.state === "open";
  }

  /** Whether this socket keeps trying by itself. One the hub ended does not. */
  isRetrying(): boolean {
    return this.stream !== null && this.stream.state !== "closed";
  }

  /** A manual retry: skip the backoff wait and try now. A socket that is
   *  open or already opening is left alone. */
  reconnectNow(): void {
    this.stream?.reconnectNow();
  }

  close(): void {
    this.closed = true;
    this.stopReauthTimer();
    this.stream?.close();
    this.stream = null;
  }
}
