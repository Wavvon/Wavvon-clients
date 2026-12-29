import { DndContext } from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";
import { useMemo, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { NotifyMode } from "../../types";
import type { HubLayout } from "../../utils/hubLayout";
import { MessageContent } from "../MessageContent";
import { Avatar } from "../Avatar";
import { EventCard } from "../events/EventCard";
import { HubTopBar } from "../layout/HubTopBar";
import { SortableCategoryItem, SortableChannelItem } from "../SortableItems";
import { UserListGrouped } from "../users/UserListGrouped";
import { SAMPLE_ACTIVITY, SAMPLE_CHANNELS, SAMPLE_EVENT, SAMPLE_HUBS, SAMPLE_PEOPLE, SAMPLE_VOICE } from "./previewData";
import type { PartId } from "./previewPlaces";
import { PART_LABEL } from "./themeLabels";

const noop = () => {};
const LAYOUT: HubLayout = { pinned: SAMPLE_HUBS.map((h) => h.hub_id), folders: [] };
const NOTIFY: Record<string, NotifyMode> = {};
const IDS = SAMPLE_CHANNELS.map((c) => c.id);

// Literal keys (not built from ids) so the unused-keys check can see them.
const CHANNEL_NAME_KEY: Record<string, string> = {
  general: "themeeditor.sample.channel_general",
  weather: "themeeditor.sample.channel_weather",
  events: "themeeditor.sample.channel_events",
};
const HUB_NAME_KEY: Record<string, string> = {
  "hub-orbit": "themeeditor.sample.hub_orbit",
  "hub-green": "themeeditor.sample.hub_green",
  "hub-red": "themeeditor.sample.hub_red",
  "hub-violet": "themeeditor.sample.hub_violet",
};

function Part({ id, label, className, children }: { id: PartId; label: string; className?: string; children: ReactNode }) {
  return (
    <div className={`te-part${className ? ` ${className}` : ""}`} data-part={id} data-label={label} role="button" tabIndex={0} aria-label={label}>
      <div className="te-part-inner" inert>{children}</div>
    </div>
  );
}

interface Props {
  vars: CSSProperties;
  scheme: "dark" | "light";
  /** The theme's background image, behind every panel, with the veil on top. */
  background?: CSSProperties;
  chips: ReactNode;
}

/** The whole client drawn with sample data, every part a button that opens its colours. The theme's variables are set on this element only. */
export function ThemePreview({ vars, scheme, background, chips }: Props) {
  const { t } = useTranslation();
  const event = useMemo(() => ({ ...SAMPLE_EVENT, title: t("themeeditor.sample.event_title"), description: t("themeeditor.sample.event_body") }), [t]);
  const known = useMemo(() => new Set(SAMPLE_PEOPLE.map((u) => u.display_name ?? "")), []);
  // The sample content follows the app language, like the rest of the editor.
  const channels = useMemo(() => SAMPLE_CHANNELS.map((c) => {
    const key = CHANNEL_NAME_KEY[c.id];
    if (!key) return c;
    return { ...c, name: t(key), description: c.id === "general" ? t("themeeditor.sample.topic") : c.description };
  }), [t]);
  const hubs = useMemo(() => SAMPLE_HUBS.map((h) => ({ ...h, hub_name: t(HUB_NAME_KEY[h.hub_id]) })), [t]);
  const general = channels.find((c) => c.id === "general")!;
  const category = (id: string, name: string) => (
    <SortableCategoryItem key={id} channel={{ ...channels.find((c) => c.id === id)!, name }} collapsed={false} childCount={0} onToggleCollapsed={noop} onContextMenu={noop} onAdd={noop} />
  );
  const item = (id: string, over: { selected?: boolean; unread?: boolean } = {}) => (
    <SortableChannelItem
      key={id}
      channel={channels.find((c) => c.id === id)!}
      selected={!!over.selected}
      unread={!!over.unread}
      muted={false}
      participants={id === "hangar" ? SAMPLE_VOICE : []}
      isCurrentVoiceChannel={false}
      speaking={id === "hangar" ? new Set(["pk-luna"]) : undefined}
      onClick={noop}
      onDoubleClick={noop}
      onContextMenu={noop}
    />
  );

  return (
    <div className="te-stage" data-theme-scope={scheme} style={{ ...vars, ...background }}>
      <Part id="topbar" label={t(PART_LABEL.topbar)}>
        <HubTopBar
          hubs={hubs}
          activeHubId="hub-orbit"
          view="channels"
          multiHub
          layout={LAYOUT}
          onLayoutChange={noop}
          unreadByHub={{ "hub-red": 3 }}
          noticeByHub={{ "hub-red": { mention: true, at: 0 } }}
          mentionsByChannel={{ "hub-red": { general: 3 } }}
          unreadDmCount={0}
          pingByHub={{}}
          hubNotifyMode={NOTIFY}
          voiceHubId="hub-orbit"
          onSwitchToDms={noop}
          onOpenActivity={noop}
          activityOpen={false}
          onBackToChannels={noop}
          onSwitchHub={noop}
          onRemoveHub={noop}
          onOpenSearch={noop}
          userMenu={{ name: "luna", publicKey: "pk-luna", status: "online", customStatus: null, onSetStatus: noop, onSetCustomStatus: noop, onOpenSettings: noop }}
        />
      </Part>
      <div className="te-body">
        <Part id="sidebar" label={t(PART_LABEL.sidebar)} className="sidebar te-sidebar">
          <DndContext>
            <SortableContext items={IDS}>
              <ul className="channel-list">
                {category("cat-text", t("themeeditor.sample.cat_text"))}
                {item("general", { selected: true })}
                {item("weather")}
                {item("events", { unread: true })}
                {category("cat-voice", t("themeeditor.sample.cat_voice"))}
                {item("hangar")}
              </ul>
            </SortableContext>
          </DndContext>
        </Part>
        <div className="content te-content">
          <Part id="header" label={t(PART_LABEL.header)}>
            <div className="channel-header">
              <div className="channel-header-info">
                <h1 className="channel-header-title">{"# "}{general.name}</h1>
                <p className="channel-description">{general.description}</p>
              </div>
            </div>
          </Part>
          <Part id="messages" label={t(PART_LABEL.messages)} className="te-messages">
            <ol className="messages">
              <li className="message message-row">
                <span className="message-avatar"><Avatar name="luna" pubkey="pk-luna" size={40} /></span>
                <span className="message-meta"><span className="message-sender">luna</span><span className="message-time">21:02</span></span>
                <span className="message-main"><span className="message-content">{t("themeeditor.sample.message_one")}</span></span>
              </li>
              <li className="message message-row message-mentioned">
                <span className="message-avatar"><Avatar name="sky.ale" pubkey="pk-sky" size={40} /></span>
                <span className="message-meta"><span className="message-sender">sky.ale</span><span className="message-time">21:03</span></span>
                <span className="message-main"><span className="message-content"><MessageContent content={t("themeeditor.sample.message_two")} knownNames={known} myName={null} /></span></span>
              </li>
            </ol>
          </Part>
          <Part id="event" label={t(PART_LABEL.event)} className="te-event">
            <EventCard event={event} myPubkey={null} canManage={false} onRsvp={async () => {}} onUpdate={noop} onDelete={noop} />
          </Part>
          <Part id="composer" label={t(PART_LABEL.composer)} className="te-composer">
            <div className="input-area">
              <div className="composer-shell">
                <div className="composer-more"><span className="composer-btn">+</span></div>
                <input type="text" readOnly placeholder={t("composer.placeholder", { channel: general.name })} />
                <div className="composer-actions"><span className="composer-send">{">"}</span></div>
              </div>
            </div>
          </Part>
          <div className="te-chips">{chips}</div>
        </div>
        <Part id="members" label={t(PART_LABEL.members)} className="user-list-sidebar te-members">
          <UserListGrouped users={SAMPLE_PEOPLE} activity={SAMPLE_ACTIVITY} myPubkey="pk-luna" />
        </Part>
      </div>
    </div>
  );
}


