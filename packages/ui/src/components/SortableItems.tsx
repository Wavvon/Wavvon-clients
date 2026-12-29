import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Channel } from "@wavvon/core";
import { uploadUrl } from "@wavvon/sdk";
import type { SoundboardChip, VoiceParticipant } from "../types";
import { ChannelIcon, VolumeIcon, GearIcon, PlusIcon, CloseIcon, ChevronIcon, ExpandIcon, BellOffIcon, CameraOnIcon, MicOffIcon, DeafenIcon } from "./Icons";
import { Avatar } from "./Avatar";
import { SoundboardBurst } from "./SoundboardBurst";
import { safeRoleColor } from "../utils/roleAppearance";

/** Hub icon wrapped in dnd-kit's useSortable so the user can drag-reorder
 * the hub sidebar. The drag handle is the whole icon — there's no second
 * action you'd want to bind to the icon itself except click, and that
 * still works because dnd-kit only kicks in after a small drag distance. */
export function SortableHubIcon({
  hubId,
  children,
}: {
  hubId: string;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: hubId });
  return (
    <div
      ref={setNodeRef}
      className={`hub-icon-wrap ${isDragging ? "dragging" : ""}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
    >
      {children}
    </div>
  );
}

/** A single voice-roster row. Right-click opens the caller's move-to-channel
 *  menu when provided (desktop has none — it never grew that feature);
 *  otherwise it falls back to desktop's own per-participant gain popover. */
/** A participant's own mute or deafen, as they reported it. */
export function SelfStateIcon({ participant }: { participant: VoiceParticipant }) {
  const { t } = useTranslation();
  if (participant.deafened) {
    return (
      <span className="voice-self-state" title={t("voice.participant.deafened")} aria-label={t("voice.participant.deafened")}>
        <DeafenIcon size={13} muted />
      </span>
    );
  }
  if (participant.muted) {
    return (
      <span className="voice-self-state" title={t("voice.participant.muted")} aria-label={t("voice.participant.muted")}>
        <MicOffIcon size={13} />
      </span>
    );
  }
  return null;
}

export function VoiceParticipantRow({
  participant,
  avatar,
  speaking,
  cameraOn,
  gain,
  isWhisperingToMe,
  soundboardChips,
  onSetGain,
  onContextMenu,
}: {
  participant: VoiceParticipant;
  soundboardChips?: SoundboardChip[];
  avatar?: string | null;
  speaking?: boolean;
  cameraOn?: boolean;
  gain: number;
  isWhisperingToMe?: boolean;
  onSetGain?: (publicKey: string, gainPct: number) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const label = participant.display_name || participant.public_key.slice(0, 12);

  return (
    <li
      className={`channel-participant${speaking ? " speaking" : ""}`}
      data-pubkey={participant.public_key}
      onContextMenu={
        onContextMenu || onSetGain
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              if (onContextMenu) onContextMenu(e);
              else setOpen((v) => !v);
            }
          : undefined
      }
    >
      {/* A face, at the same size as a channel name. Who is in a room is the
          reason anyone walks into it, so the roster is not a footnote. */}
      <Avatar src={avatar} name={label} pubkey={participant.public_key} size={22} />
      <SoundboardBurst chips={soundboardChips} pubkey={participant.public_key} />
      <span className="channel-participant-name">{label}</span>
      {cameraOn && (
        <span className="muted" title={t("voice.participant.camera_on")} aria-label={t("voice.participant.camera_on")}>
          <CameraOnIcon />
        </span>
      )}
      <SelfStateIcon participant={participant} />
      {isWhisperingToMe && (
        <span className="participant-whisper-badge" title={`${label} is whispering`}>
          whispering
        </span>
      )}
      {gain !== 100 && (
        <span
          className={`participant-gain-badge ${gain === 0 ? "gain-muted" : gain > 100 ? "gain-boosted" : "gain-reduced"}`}
          aria-label={`Volume: ${gain}%`}
        >
          <VolumeIcon level={gain === 0 ? "muted" : gain > 100 ? "boosted" : "reduced"} />
        </span>
      )}
      {open && onSetGain && (
        <div className="participant-volume-popover" onClick={(e) => e.stopPropagation()}>
          <div className="participant-volume-label">Volume: {gain}%</div>
          <input
            type="range"
            min={0}
            max={200}
            step={5}
            value={gain}
            className="participant-volume-slider"
            onChange={(e) => onSetGain(participant.public_key, Number(e.target.value))}
          />
          <div className="participant-volume-actions">
            <button
              className="participant-volume-reset"
              onClick={() => { onSetGain(participant.public_key, 100); setOpen(false); }}
            >
              {t("channel.sidebar.volume_reset")}
            </button>
            <button className="participant-volume-close" onClick={() => setOpen(false)} aria-label={t("modal.close")} title={t("modal.close")}><CloseIcon size={12} /></button>
          </div>
        </div>
      )}
    </li>
  );
}


/** "banana, you and 40 others": the first two names, self as "you", then a count. */
export function voiceSummary(
  participants: VoiceParticipant[],
  selfPubkey: string | null | undefined,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  const self = participants.find((p) => p.public_key === selfPubkey);
  const others = participants.filter((p) => p !== self);
  const named = others.slice(0, self ? 1 : 2).map((p) => p.display_name || p.public_key.slice(0, 8));
  const names = self ? [...named, t("channel.voice.you")] : named;
  return t("channel.voice.summary", { names: names.join(", "), count: participants.length - names.length });
}

// Up to this many people a room lists them in full; past it, a face stack
// and one line sum it up and the roster opens on demand.
const SUMMARY_AFTER = 3;

export function SortableChannelItem({
  channel,
  activeHubId,
  selected,
  unread,
  unreadCount,
  mentionCount,
  muted,
  participants,
  isCurrentVoiceChannel,
  hubUrl,
  ownerDisplayName,
  style,
  depth,
  depthOverflow,
  tabIndex,
  itemRef,
  voiceGains,
  onSetVoiceGain,
  inboundWhispers,
  avatars,
  speaking,
  cameraOn,
  soundboardChips,
  hasDraft,
  joinable = true,
  unavailable,
  onClick,
  onDoubleClick,
  onContextMenu,
  onKeyDown,
  onSettings,
  settingsDisabledReason,
  onParticipantContextMenu,
  selfPubkey,
}: {
  channel: Channel;
  activeHubId?: string | null;
  selected: boolean;
  unread: boolean;
  unreadCount?: number;
  mentionCount?: number;
  muted: boolean;
  participants: VoiceParticipant[];
  isCurrentVoiceChannel: boolean;
  hubUrl?: string;
  /** Resolved display name (or short pubkey) of a temp room's owner, for the tooltip. */
  ownerDisplayName?: string | null;
  style?: React.CSSProperties;
  /** True nesting depth, unclamped — powers aria-level (nested-channels-ux.md §2.5). */
  depth?: number;
  /** Past the indent cap: show a marker instead of more indent (§2.2). */
  depthOverflow?: boolean;
  tabIndex?: number;
  itemRef?: (el: HTMLLIElement | null) => void;
  /** Per-participant playback gain (0-200%) keyed by pubkey — desktop's voice
   *  roster volume control. Omit to render plain participant rows. */
  voiceGains?: Record<string, number>;
  onSetVoiceGain?: (publicKey: string, gainPct: number) => void;
  /** Pubkeys currently whispering to the local user. */
  inboundWhispers?: Set<string>;
  /** Member avatars by pubkey, from the member list the client already holds.
   *  An alliance visitor is not in it and falls back to initials. */
  avatars?: Map<string, string | null>;
  speaking?: Set<string>;
  /** Pubkeys with their camera on; a camera is seen only inside its room,
   *  so this is how the sidebar says who has one on. */
  cameraOn?: Set<string>;
  /** Recent soundboard plays in this room, for the burst on the player. */
  soundboardChips?: SoundboardChip[];
  /** Unsent-draft lookup, keyed by `${hubId}/${channelId}`. Omit to hide the badge. */
  hasDraft?: (draftKey: string) => boolean;
  /** A double click joins voice here; false on a hub where only voice
   *  channels can be joined and this is not one. */
  joinable?: boolean;
  /** Why the channel cannot be opened now; the row stays, disabled. */
  unavailable?: string;
  onClick: () => void;
  onDoubleClick: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  onSettings?: (e: React.MouseEvent) => void;
  /** Why the settings cannot be opened here; the gear stays, disabled. */
  settingsDisabledReason?: string;
  /** Right-click on a roster participant — the mover's "Move to channel…" surface (events.md §7.1). */
  onParticipantContextMenu?: (e: React.MouseEvent, participant: VoiceParticipant) => void;
  /** Self, named "you" in the summary of a busy room. */
  selfPubkey?: string | null;
}) {
  const { t } = useTranslation();
  // A busy room is summed up in one line; the roster opens on demand.
  const [rosterOpen, setRosterOpen] = useState(false);
  const busy = participants.length > SUMMARY_AFTER;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: channel.id });
  const setRefs = (el: HTMLLIElement | null) => {
    setNodeRef(el);
    itemRef?.(el);
  };

  const isBanner = channel.channel_type === "banner";
  const isSpawner = channel.channel_type === "spawner";
  const isTemporary = channel.is_temporary === true;
  const bannerSrc = channel.banner_url
    ? channel.banner_url
    : channel.banner_file_id && hubUrl
      ? channel.allied
        ? `${hubUrl}/alliances/${encodeURIComponent(channel.allied.alliance_id)}/uploads/${encodeURIComponent(channel.banner_file_id)}`
        : uploadUrl(hubUrl, channel.banner_file_id)
      : undefined;

  if (isBanner) {
    return (
      <li
        ref={setRefs}
        id={`sidebar-node-${channel.id}`}
        className={`channel-item-wrap ${isDragging ? "dragging" : ""}`}
        style={{
          transform: CSS.Transform.toString(transform),
          transition,
          ...style,
        }}
        onContextMenu={onContextMenu}
        {...attributes}
        {...listeners}
      >
        {bannerSrc && (
          <img
            src={bannerSrc}
            alt=""
            style={{ width: "100%", height: "auto", display: "block", borderRadius: 4 }}
          />
        )}
        {/* Management affordance for admins: without this a banner renders as a
            bare (often empty) row with no way to rename or delete it. Members
            still see just the image. */}
        {onSettings && (
          <div
            className="channel-banner-manage"
            style={{ display: "flex", alignItems: "center", gap: 4, padding: "2px 4px" }}
          >
            <span className="muted" style={{ flex: 1, fontSize: "var(--text-xs)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {channel.name}
            </span>
            <button
              className="channel-settings-btn"
              onClick={(e) => { e.stopPropagation(); onSettings(e); }}
              disabled={!!settingsDisabledReason}
              title={settingsDisabledReason ?? t("channel.sidebar.channel_settings")}
              aria-label={t("channel.sidebar.channel_settings")}
            >
              <GearIcon size={14} />
            </button>
          </div>
        )}
      </li>
    );
  }

  const ariaLabelParts = [channel.name];
  if (isSpawner) {
    ariaLabelParts.push(t("channel.spawner.tooltip"));
  } else {
    const uc = unreadCount ?? 0;
    const mc = mentionCount ?? 0;
    if (uc > 0) ariaLabelParts.push(`${uc} unread ${uc === 1 ? "message" : "messages"}`);
    if (mc > 0) ariaLabelParts.push(`${mc} ${mc === 1 ? "mention" : "mentions"}`);
    if (participants.length > 0) ariaLabelParts.push(`${participants.length} ${participants.length === 1 ? "person" : "people"} in voice`);
  }
  if (unavailable) ariaLabelParts.push(unavailable);
  const channelAriaLabel = ariaLabelParts.join(", ");

  const itemTitle = unavailable ? unavailable : isSpawner
    ? t("channel.spawner.tooltip")
    : isTemporary
      ? t("channel.temp.owner_tooltip", { name: ownerDisplayName || (channel.owner_pubkey ?? "").slice(0, 12) })
      : joinable
        ? t("channel.sidebar.dblclick_join")
        : undefined;

  return (
    <li
      ref={setRefs}
      id={`sidebar-node-${channel.id}`}
      tabIndex={tabIndex}
      aria-level={depth !== undefined ? depth + 1 : undefined}
      onKeyDown={onKeyDown}
      className={`channel-item-wrap ${isDragging ? "dragging" : ""}`}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        ...style,
      }}
    >
      {/* Drag listeners + click/dblclick live on the inner row, not the
          outer li, so the nested participants list isn't a drag handle and
          dblclick on a participant doesn't trigger a voice join. */}
      <div
        className={`channel-item ${selected ? "selected" : ""} ${
          unread ? "unread" : ""
        } ${muted ? "muted" : ""} ${
          isCurrentVoiceChannel ? "in-voice-here" : ""
        } ${isSpawner ? "channel-item-spawner" : ""} ${unavailable ? "unavailable" : ""}`}
        onClick={unavailable ? undefined : onClick}
        onDoubleClick={unavailable ? undefined : onDoubleClick}
        onContextMenu={onContextMenu}
        title={itemTitle}
        {...attributes}
        {...listeners}
        aria-disabled={unavailable ? true : undefined}
        aria-label={channelAriaLabel}
      >
        {depthOverflow && (
          <span className="channel-depth-marker" aria-hidden="true">›</span>
        )}
        <ChannelIcon icon={channel.icon} customIconSvg={channel.custom_icon_svg} channelType={channel.channel_type} />
        <span className="channel-name">{channel.name}</span>
        {!isSpawner && (mentionCount ?? 0) > 0 ? (
          <span className="hub-unread-pill mention channel-mention-pill" aria-hidden="true">{mentionCount! > 99 ? "99+" : mentionCount}</span>
        ) : !isSpawner && unread ? (
          <span className="channel-unread-dot" aria-hidden="true" />
        ) : null}
        {!isSpawner && participants.length > 0 && (
          <span className="channel-voice-count" title={t("channel.voice.count", { count: participants.length })}>
            {participants.length}
          </span>
        )}
        {isTemporary && (
          <span className="channel-temp-badge">{t("channel.temp.badge")}</span>
        )}
        {channel.nsfw && (
          <span className="channel-temp-badge" title={t("channel.sidebar.nsfw_badge")}>NSFW</span>
        )}
        {!isSpawner && activeHubId && hasDraft?.(`${activeHubId}/${channel.id}`) && (
          <span className="channel-draft-badge" title={t("channel.sidebar.draft_title")}>{t("channel.sidebar.draft_badge")}</span>
        )}
        {!isSpawner && muted && (
          <span className="channel-muted-icon" title={t("channel.sidebar.muted")} aria-hidden="true">
            <BellOffIcon size={12} />
          </span>
        )}
        {onSettings && (
          <button
            className="channel-settings-btn"
            onClick={(e) => { e.stopPropagation(); onSettings(e); }}
            disabled={!!settingsDisabledReason}
            title={settingsDisabledReason ?? t("channel.sidebar.channel_settings")}
            aria-label={t("channel.sidebar.channel_settings")}
          >
            <GearIcon size={14} />
          </button>
        )}
      </div>
      {!isSpawner && busy && (
        <button
          type="button"
          className="channel-voice-summary"
          aria-expanded={rosterOpen}
          onClick={() => setRosterOpen((v) => !v)}
        >
          <span className="channel-voice-stack" aria-hidden="true">
            {participants.slice(0, 3).map((p) => (
              <span key={p.public_key} className={`channel-voice-face${speaking?.has(p.public_key) ? " speaking" : ""}`}>
                <Avatar src={avatars?.get(p.public_key)} name={p.display_name || p.public_key} pubkey={p.public_key} size={20} self={p.public_key === selfPubkey} />
              </span>
            ))}
          </span>
          <span className="channel-voice-names">{voiceSummary(participants, selfPubkey, t)}</span>
        </button>
      )}
      {!isSpawner && participants.length > 0 && (!busy || rosterOpen) && (
        <ul className="channel-participants">
          {participants.map((p) => (
            <VoiceParticipantRow
              key={p.public_key}
              participant={p}
              avatar={avatars?.get(p.public_key)}
              speaking={speaking?.has(p.public_key)}
              cameraOn={cameraOn?.has(p.public_key)}
              gain={voiceGains?.[p.public_key] ?? 100}
              isWhisperingToMe={inboundWhispers?.has(p.public_key)}
              soundboardChips={soundboardChips}
              onSetGain={onSetVoiceGain}
              onContextMenu={onParticipantContextMenu ? (e) => onParticipantContextMenu(e, p) : undefined}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function SortableCategoryItem({
  channel,
  children,
  collapsed,
  childCount,
  style,
  depth,
  depthOverflow,
  isDragTarget,
  tabIndex,
  itemRef,
  onToggleCollapsed,
  onContextMenu,
  onKeyDown,
  onAdd,
  addDisabledReason,
  onSettings,
  settingsDisabledReason,
  onFocusSubtree,
  focusSubtreeLabel,
}: {
  channel: Channel;
  children?: React.ReactNode;
  collapsed: boolean;
  childCount: number;
  style?: React.CSSProperties;
  /** True nesting depth, unclamped — powers aria-level (nested-channels-ux.md §2.5). */
  depth?: number;
  /** Past the indent cap: show a marker instead of more indent (§2.2). */
  depthOverflow?: boolean;
  isDragTarget?: boolean;
  tabIndex?: number;
  itemRef?: (el: HTMLLIElement | null) => void;
  onToggleCollapsed: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  onAdd: () => void;
  /** Set when the viewer cannot create a channel here: the "+" is disabled and says why. */
  addDisabledReason?: string;
  onSettings?: (e: React.MouseEvent) => void;
  /** Why the settings cannot be opened here; the gear stays, disabled. */
  settingsDisabledReason?: string;
  /** Provided only past DRILL_DEPTH — re-roots the sidebar to this category (§2.2 drill-in). */
  onFocusSubtree?: () => void;
  focusSubtreeLabel?: string;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: channel.id });
  const setRefs = (el: HTMLLIElement | null) => {
    setNodeRef(el);
    itemRef?.(el);
  };
  const catColor = safeRoleColor(channel.color);

  return (
    <li
      role="group"
      aria-label={channel.name}
      id={`sidebar-node-${channel.id}`}
      ref={setRefs}
      tabIndex={tabIndex}
      aria-level={depth !== undefined ? depth + 1 : undefined}
      onKeyDown={onKeyDown}
      className={`category-group ${isDragging ? "dragging" : ""}`}
      style={{
        transform: isDragTarget ? undefined : CSS.Transform.toString(transform),
        transition: isDragTarget ? undefined : transition,
        ...style,
      }}
    >
      <div
        className={`category-header ${isDragTarget ? "drag-target" : ""}`}
        style={catColor ? {
          background: `${catColor}26`,
          borderLeft: `3px solid ${catColor}`,
          paddingLeft: "6px",
        } : undefined}
        onContextMenu={onContextMenu}
        {...attributes}
        {...listeners}
      >
        <button
          className="category-chevron"
          aria-expanded={!collapsed}
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapsed();
          }}
          title={collapsed ? t("channel.sidebar.expand") : t("channel.sidebar.collapse")}
        >
          <ChevronIcon size={12} dir={collapsed ? "right" : "down"} />
        </button>
        {depthOverflow && (
          <span className="channel-depth-marker" aria-hidden="true">›</span>
        )}
        {(channel.icon || channel.custom_icon_svg) && (
          <ChannelIcon icon={channel.icon} customIconSvg={channel.custom_icon_svg} size={13} />
        )}
        {/* Shown as the owner typed it. Upper-casing it here is why the
            stylesheet's own text-transform sweep could never reach it. */}
        <span className="category-name">{channel.name}</span>
        {collapsed && childCount > 0 && (
          <span className="category-count" aria-hidden="true">{childCount}</span>
        )}
        {onFocusSubtree && (
          <button
            className="btn-icon-small category-focus-btn"
            onClick={(e) => { e.stopPropagation(); onFocusSubtree(); }}
            title={focusSubtreeLabel}
            aria-label={focusSubtreeLabel}
          >
            <ExpandIcon size={13} />
          </button>
        )}
        <button
          className="btn-icon-small"
          onClick={(e) => { e.stopPropagation(); onAdd(); }}
          disabled={!!addDisabledReason}
          title={addDisabledReason ?? t("channel.sidebar.add")}
        >
          <PlusIcon size={13} />
        </button>
        {onSettings && (
          <button
            className="btn-icon-small category-settings-btn"
            onClick={(e) => { e.stopPropagation(); onSettings(e); }}
            disabled={!!settingsDisabledReason}
            title={settingsDisabledReason ?? t("channel.sidebar.category_settings")}
          >
            <GearIcon size={14} />
          </button>
        )}
      </div>
      {!collapsed && children}
    </li>
  );
}
