import { useState, useRef, useEffect, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { playMentionPing, playSound, slowmodeRetryAfter, fileKey, newId, sendIds } from "@wavvon/core";
import { saveDraft, loadDraft, clearDraft, allianceDraftKey } from "../utils/drafts";
import { MAX_ATTACHMENT_BYTES } from "../constants";
import { takeText, addressedToMe, askConfirm, firstUnreadId as findFirstUnread, notifyDelivery, readFileAsB64, useJumpToMessage, useOlderPages, usePendingFiles, type PendingFilesState, type SelectedAllianceChannel, type StickerToSend } from "@wavvon/ui";
import { uploadAttachment } from "../utils/uploadAttachment";
import { listenerScope } from "../utils/listenerScope";
import type { Channel, Message, Attachment, AllianceInfo, AllianceSharedChannel, NotifyMode, PresenceStatus } from "../types";
import i18n from "@wavvon/i18n";

export interface ChannelMessagesParams {
  activeHubIdRef: RefObject<string | null>;
  publicKeyRef: RefObject<string | null>;
  myDisplayNameRef: RefObject<string | null>;
  /** Names of the mentionable roles held on the active hub. */
  myMentionRolesRef: RefObject<string[]>;
  channelsRef: RefObject<Channel[]>;
  hubsRef: RefObject<{ hub_id: string; hub_name: string }[]>;
  selectedChannelIdRef: RefObject<string | null>;
  myPresenceRef: RefObject<{ status: PresenceStatus }>;
  view: "channels" | "dms";
  effectiveNotifyMode: (hubId: string, channelId: string) => NotifyMode;
  bumpUnread: (hubId: string, channelId: string, mention?: boolean) => void;
  clearUnread: (hubId: string, channelId: string) => void;
  setFirstNotify: (hubId: string, channelId: string, messageId: string) => void;
  clearFirstNotify: (hubId: string, channelId: string) => void;
  clearAllTyping: () => void;
  setError: (msg: string) => void;
  setToast: (msg: string) => void;
  // The alliance axis lives in useAlliances (packages/ui) on both clients;
  // this hook only wires it to the composer and the channel selection.
  selectedAllianceChannel: SelectedAllianceChannel | null;
  allianceMessages: Message[];
  setSelectedAllianceChannel: React.Dispatch<React.SetStateAction<SelectedAllianceChannel | null>>;
  setAllianceMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  clearSelectedAllianceChannel: () => void;
  selectSharedAllianceChannel: (alliance: AllianceInfo, ch: AllianceSharedChannel) => Promise<void>;
  sendAllianceMessage: (content: string, files?: { file: File; asFile: boolean }[]) => Promise<boolean>;
  sendAllianceVoice: (file: File) => Promise<void>;
  sendAllianceSticker: (sticker: StickerToSend) => Promise<void>;
}

export interface ChannelMessagesReturn {
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  inputText: string;
  setInputText: (v: string) => void;
  pendingFiles: PendingFilesState;
  /** Files for the next message in the open alliance channel. */
  allianceFiles: PendingFilesState;
  replyTarget: Message | null;
  setReplyTarget: React.Dispatch<React.SetStateAction<Message | null>>;
  editingMessageId: string | null;
  editingDraft: string;
  setEditingDraft: React.Dispatch<React.SetStateAction<string>>;
  stickToBottom: boolean;
  setStickToBottom: React.Dispatch<React.SetStateAction<boolean>>;
  newWhileScrolledUp: number;
  setNewWhileScrolledUp: React.Dispatch<React.SetStateAction<number>>;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  searchResults: Message[] | null;
  setSearchResults: React.Dispatch<React.SetStateAction<Message[] | null>>;
  searchOpen: boolean;
  setSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  selectedChannel: Channel | null;
  selectedAllianceChannel: SelectedAllianceChannel | null;
  allianceMessages: Message[];
  mentionPingEnabled: boolean;
  setMentionPingEnabled: (v: boolean) => void;
  selectChannel: (channel: Channel) => Promise<void>;
  selectAllianceChannel: (alliance: AllianceInfo, ch: AllianceSharedChannel) => Promise<void>;
  clearSelectedChannel: () => void;
  setSelectedAllianceChannel: React.Dispatch<React.SetStateAction<SelectedAllianceChannel | null>>;
  setAllianceMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  handleSend: () => Promise<void>;
  handleSendSticker: (channelId: string, stickerId: string) => Promise<void>;
  handleSendVoice: (file: File) => Promise<void>;
  handleSendAllianceMessage: () => Promise<void>;
  handleSendAllianceVoice: (file: File) => Promise<void>;
  handleSendAllianceSticker: (sticker: StickerToSend) => Promise<void>;
  startEditingMessage: (m: Message) => void;
  cancelEditingMessage: () => void;
  handleSaveEditedMessage: () => Promise<void>;
  handleDeleteMessage: (messageId: string) => Promise<void>;
  toggleReaction: (messageId: string, emoji: string) => Promise<void>;
  handleKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  scrollToMessage: (id: string) => void;
  markUnread: (message: Message) => Promise<void>;
  markRead: () => void;
  firstUnreadId: string | null;
  closeSearch: () => void;
  handleMessagesScroll: () => void;
  jumpToBottom: () => void;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  messagesEndChannelRef: React.RefObject<HTMLLIElement | null>;
  messagesContainerRef: React.RefObject<HTMLOListElement | null>;
  messageInputRef: React.RefObject<HTMLInputElement | null>;
  stickToBottomRef: React.RefObject<boolean>;
  selectedChannelForTypingRef: React.RefObject<Channel | null>;
}

type PendingNotifEntry = {
  hubName: string;
  channels: Map<string, { name: string; count: number; isMention: boolean }>;
  timer: ReturnType<typeof setTimeout>;
};

export function useChannelMessages({
  activeHubIdRef,
  publicKeyRef,
  myDisplayNameRef,
  myMentionRolesRef,
  channelsRef,
  hubsRef,
  selectedChannelIdRef,
  myPresenceRef,
  view,
  effectiveNotifyMode,
  bumpUnread,
  clearUnread,
  setFirstNotify,
  clearFirstNotify,
  clearAllTyping,
  setError,
  setToast,
  selectedAllianceChannel,
  allianceMessages,
  setSelectedAllianceChannel,
  setAllianceMessages,
  clearSelectedAllianceChannel,
  selectSharedAllianceChannel,
  sendAllianceMessage,
  sendAllianceVoice,
  sendAllianceSticker,
}: ChannelMessagesParams): ChannelMessagesReturn {
  const [messages, setMessages] = useState<Message[]>([]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [inputText, setInputTextState] = useState("");
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState("");
  const [stickToBottom, setStickToBottom] = useState(true);
  const stickToBottomRef = useRef(true);
  const [newWhileScrolledUp, setNewWhileScrolledUp] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Message[] | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedChannel, setSelectedChannel] = useState<Channel | null>(null);
  const pendingFiles = usePendingFiles(selectedChannel?.id ?? null);
  const allianceFiles = usePendingFiles(
    selectedAllianceChannel ? `alliance:${selectedAllianceChannel.alliance_id}/${selectedAllianceChannel.channel.channel_id}` : null,
  );
  const [firstUnreadId, setFirstUnreadId] = useState<string | null>(null);
  // Set by "Mark as unread": leaving the channel must not mark it read again.
  const markedUnreadRef = useRef(false);

  // Back from the direct messages: what came to the open channel is seen now.
  useEffect(() => {
    if (view !== "channels" || !selectedChannel || markedUnreadRef.current) return;
    if (activeHubIdRef.current) clearUnread(activeHubIdRef.current, selectedChannel.id);
    invoke("mark_channel_read", { channelId: selectedChannel.id }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const [mentionPingEnabled, setMentionPingEnabledState] = useState<boolean>(() => {
    try { return localStorage.getItem("wavvon.mentionPing") !== "0"; } catch { return true; }
  });
  const mentionPingRef = useRef(mentionPingEnabled);
  const viewRef = useRef(view);
  viewRef.current = view;
  // The socket listeners below are registered once; the notify levels change
  // after that, so they must read the latest resolver, not the first one.
  const effectiveNotifyModeRef = useRef(effectiveNotifyMode);
  effectiveNotifyModeRef.current = effectiveNotifyMode;

  function setMentionPingEnabled(v: boolean) {
    setMentionPingEnabledState(v);
    mentionPingRef.current = v;
    try { localStorage.setItem("wavvon.mentionPing", v ? "1" : "0"); } catch {}
  }

  function setInputText(v: string) {
    setInputTextState(v);
  }

  useEffect(() => {
    stickToBottomRef.current = stickToBottom;
  }, [stickToBottom]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesEndChannelRef = useRef<HTMLLIElement>(null);
  const messagesContainerRef = useRef<HTMLOListElement>(null);
  const messageInputRef = useRef<HTMLInputElement>(null);
  const selectedChannelForTypingRef = useRef<Channel | null>(null);

  useEffect(() => {
    selectedChannelForTypingRef.current = selectedChannel;
  }, [selectedChannel]);

  // Keyed on the newest message, not the count: an older page loaded by
  // scrollback grows the list without anything new having arrived.
  const newestMessageId = messages[messages.length - 1]?.id;
  useEffect(() => {
    if (stickToBottom) {
      setNewWhileScrolledUp(0);
    } else {
      setNewWhileScrolledUp((n) => n + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newestMessageId]);

  const { loadOlder: loadOlderMessages, loadUntil } = useOlderPages({
    containerRef: messagesContainerRef,
    items: messages,
    setItems: setMessages,
    fetchOlder: (beforeId) =>
      invoke<Message[]>("get_messages", { channelId: selectedChannel!.id, cursor: beforeId }),
    resetKey: selectedChannel?.id ?? null,
  });

  useEffect(() => {
    setStickToBottom(true);
    setNewWhileScrolledUp(0);
    if (selectedChannel) {
      setTimeout(() => messageInputRef.current?.focus(), 0);
    }
  }, [selectedChannel?.id]);

  useEffect(() => {
    if (!selectedChannel) { setSearchResults(null); return; }
    const q = searchQuery.trim();
    if (!q) { setSearchResults(null); return; }
    let cancelled = false;
    const handle = setTimeout(async () => {
      try {
        const r = await invoke<Message[]>("search_messages", { channelId: selectedChannel.id, query: q });
        if (!cancelled) setSearchResults(r);
      } catch (e) {
        if (!cancelled) setError(String(e));
      }
    }, 200);
    return () => { cancelled = true; clearTimeout(handle); };
  }, [searchQuery, selectedChannel]);

  const pendingNotifsRef = useRef<Map<string, PendingNotifEntry>>(new Map());

  function flushNotif(hubId: string) {
    const entry = pendingNotifsRef.current.get(hubId);
    if (!entry) return;
    pendingNotifsRef.current.delete(hubId);
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const channelList = [...entry.channels.values()];
    const totalCount = channelList.reduce((n, c) => n + c.count, 0);
    const hasMention = channelList.some((c) => c.isMention);
    let title: string;
    let where: string;
    if (channelList.length === 1) {
      const channel = channelList[0].name;
      title = i18n.t(hasMention ? "notify.batch.mentioned_in" : "notify.batch.new_in_channel", { channel });
      where = entry.hubName;
    } else {
      title = i18n.t(hasMention ? "notify.batch.mentions_in_hub" : "notify.batch.new_in_hub", { hub: entry.hubName });
      where = channelList.map((c) => `#${c.name}`).join(", ");
    }
    try { new Notification(title, { body: i18n.t("notify.batch.count", { count: totalCount, where }) }); } catch {}
  }

  function queueNotif(hubId: string, hubName: string, channelId: string, channelName: string, isMention: boolean) {
    const map = pendingNotifsRef.current;
    const existing = map.get(hubId);
    if (existing) {
      clearTimeout(existing.timer);
      const ch = existing.channels.get(channelId);
      if (ch) {
        ch.count += 1;
        ch.isMention = ch.isMention || isMention;
      } else {
        existing.channels.set(channelId, { name: channelName, count: 1, isMention });
      }
      existing.timer = setTimeout(() => flushNotif(hubId), 3000);
    } else {
      const channels = new Map<string, { name: string; count: number; isMention: boolean }>();
      channels.set(channelId, { name: channelName, count: 1, isMention });
      map.set(hubId, {
        hubName,
        channels,
        timer: setTimeout(() => flushNotif(hubId), 3000),
      });
    }
  }

  useEffect(() => {
    const scope = listenerScope();
    (async () => {
      scope.add(
        listen<{ hub_id: string; channel_id: string; message: Message }>(
          "chat-message",
          (event) => {
            const { hub_id, channel_id, message } = event.payload;
            if (!channelsRef.current.some((c) => c.id === channel_id)) return;
            const isActiveHub = hub_id === activeHubIdRef.current;
            const isActiveChannel = isActiveHub && channel_id === selectedChannelIdRef.current;
            const addressed = addressedToMe(
              message,
              myDisplayNameRef.current,
              publicKeyRef.current,
              isActiveHub ? myMentionRolesRef.current : [],
            );
            const d = notifyDelivery({
              mode: effectiveNotifyModeRef.current(hub_id, channel_id),
              own: message.sender === publicKeyRef.current,
              addressed,
              // Behind the direct messages the channel is open but not seen.
              inActiveChannel: isActiveChannel && viewRef.current === "channels",
              dnd: myPresenceRef.current?.status === "dnd",
              focused: document.hasFocus(),
            });
            if (isActiveChannel) {
              if (d.messageSound) playSound("message");
              setMessages((prev) => {
                if (prev.some((m) => m.id === message.id)) return prev;
                return [...prev, message];
              });
            }
            if (d.unread) {
              bumpUnread(hub_id, channel_id, d.unreadMention);
              setFirstNotify(hub_id, channel_id, message.id);
            }
            if (d.mentionPing && mentionPingRef.current) playMentionPing();
            if (d.systemNotification) {
              const channelName = channelsRef.current.find((c) => c.id === channel_id)?.name ?? channel_id;
              const hubEntry = hubsRef.current.find((h) => h.hub_id === hub_id);
              const hubName = hubEntry?.hub_name ?? hub_id;
              queueNotif(hub_id, hubName, channel_id, channelName, addressed);
            }
          }
        )
      );

      scope.add(
        listen<{ hub_id: string; channel_id: string; message: Message }>(
          "chat-message-edited",
          (event) => {
            if (event.payload.hub_id !== activeHubIdRef.current) return;
            if (event.payload.channel_id !== selectedChannelIdRef.current) return;
            setMessages((prev) =>
              prev.map((m) => m.id === event.payload.message.id ? event.payload.message : m)
            );
          }
        )
      );

      scope.add(
        listen<{ hub_id: string; channel_id: string; message_id: string }>(
          "chat-message-deleted",
          (event) => {
            if (event.payload.hub_id !== activeHubIdRef.current) return;
            if (event.payload.channel_id !== selectedChannelIdRef.current) return;
            setMessages((prev) => prev.filter((m) => m.id !== event.payload.message_id));
          }
        )
      );

      scope.add(
        listen<{
          hub_id: string;
          channel_id: string;
          message_id: string;
          reactions: { emoji: string; count: number; me: boolean }[];
        }>("chat-reactions-updated", (event) => {
          if (event.payload.hub_id !== activeHubIdRef.current) return;
          if (event.payload.channel_id !== selectedChannelIdRef.current) return;
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== event.payload.message_id) return m;
              const myEmojis = new Set(
                (m.reactions ?? []).filter((r) => r.me).map((r) => r.emoji)
              );
              return {
                ...m,
                reactions: event.payload.reactions.map((r) => ({ ...r, me: myEmojis.has(r.emoji) })),
              };
            })
          );
        })
      );

      scope.add(
        listen<{ hub_id: string; channel_id: string; post_id: string }>(
          "post-created",
          (event) => {
            const { hub_id, channel_id } = event.payload;
            if (!channelsRef.current.some((c) => c.id === channel_id)) return;
            const mode = effectiveNotifyModeRef.current(hub_id, channel_id);
            if (mode !== "silent" && hub_id !== activeHubIdRef.current || channel_id !== selectedChannelIdRef.current) {
              bumpUnread(hub_id, channel_id);
            }
          }
        )
      );

      scope.add(
        listen<{ hub_id: string; channel_id: string; post_id: string }>(
          "reply-created",
          (event) => {
            const { hub_id, channel_id } = event.payload;
            if (!channelsRef.current.some((c) => c.id === channel_id)) return;
            const mode = effectiveNotifyModeRef.current(hub_id, channel_id);
            if (mode !== "silent" && (hub_id !== activeHubIdRef.current || channel_id !== selectedChannelIdRef.current)) {
              bumpUnread(hub_id, channel_id);
            }
          }
        )
      );
    })();
    return scope.close;
  }, []);

  // Bumped by every change of what is open: a history that arrives after the
  // next change belongs to a channel no longer on screen.
  const openSeqRef = useRef(0);

  async function selectChannel(channel: Channel) {
    const seq = ++openSeqRef.current;
    if (selectedChannel && selectedChannel.id !== channel.id) {
      // Whatever arrived while the channel was open was read there.
      if (!markedUnreadRef.current) {
        invoke("mark_channel_read", { channelId: selectedChannel.id }).catch(() => {});
      }
    }
    markedUnreadRef.current = false;
    setFirstUnreadId(null);
    clearSelectedAllianceChannel();
    closeSearch();
    setSelectedChannel(channel);
    setMessages([]);
    setReplyTarget(null);
    setEditingMessageId(null);
    clearAllTyping();
    const hubId = activeHubIdRef.current;
    if (hubId) {
      clearUnread(hubId, channel.id);
      setInputText(loadDraft(`${hubId}/${channel.id}`));
    } else {
      setInputText("");
    }
    const marker = invoke<number | null>("mark_channel_read", { channelId: channel.id }).catch(() => null);
    try {
      const msgs = await invoke<Message[]>("get_messages", { channelId: channel.id });
      if (seq !== openSeqRef.current) return;
      setMessages(msgs);
      const readUpTo = await marker;
      if (seq !== openSeqRef.current) return;
      setFirstUnreadId(findFirstUnread(msgs, readUpTo, publicKeyRef.current));
      await invoke("subscribe_channel", { channelId: channel.id });
    } catch (e) {
      if (seq === openSeqRef.current) setError(String(e));
    }
  }

  function clearSelectedChannel() {
    openSeqRef.current++;
    setInputText("");
    setSelectedChannel(null);
    setMessages([]);
  }

  async function selectAllianceChannel(alliance: AllianceInfo, ch: AllianceSharedChannel) {
    // The channel left behind stays subscribed: its unread marks and mentions
    // come from the same events.
    openSeqRef.current++;
    setSelectedChannel(null);
    // The box held the channel's draft, which is saved under that channel.
    const hubId = activeHubIdRef.current;
    setInputText(hubId ? loadDraft(allianceDraftKey(hubId, alliance.id, ch.channel_id)) : "");
    await selectSharedAllianceChannel(alliance, ch);
  }

  // Throws so the sticker picker can say why: it owns the error wording.
  async function handleSendSticker(channelId: string, stickerId: string) {
    const place = `sticker/${channelId}`;
    // Failed, and yet it is there: picking it again is another one.
    if (messagesRef.current.some((m) => m.id === sendIds.failedId(place))) sendIds.forget(place);
    try {
      const msg = await sendIds.send(place, stickerId, (id) => invoke<Message>("send_message", { id, channelId, content: "", stickerId }));
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    } catch (e) {
      // Only the answer was lost: the hub has already shown the sticker here.
      if (!messagesRef.current.some((m) => m.id === sendIds.failedId(place))) throw e;
      sendIds.forget(place);
    }
  }

  async function handleSend() {
    if (!selectedChannel) return;
    const seq = openSeqRef.current;
    const content = inputText;
    const reply = replyTarget;
    if (!content.trim() && pendingFiles.files.length === 0) return;
    const taken = pendingFiles.take();
    setInputText("");
    const hubId = activeHubIdRef.current;
    const draftKey = `${hubId}/${selectedChannel.id}`;
    const putTextBack = takeText(draftKey, content);
    if (hubId) clearDraft(draftKey);
    setReplyTarget(null);
    const place = `channel/${selectedChannel.id}`;
    try {
      const msg = await sendIds.send(place, [content, taken.files.map((f) => fileKey(f.file)), reply?.id], async (id) => {
        const uploaded = await Promise.all(
          taken.files.map((f) => uploadAttachment(selectedChannel.id, f.file, f.asFile)),
        );
        return invoke<Message>("send_message", {
          id,
          channelId: selectedChannel.id,
          content,
          attachmentIds: uploaded.length ? uploaded.map((a) => a.id) : null,
          replyTo: reply?.id ?? null,
        });
      }, true);
      taken.sent();
      if (seq === openSeqRef.current) setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
    } catch (e) {
      // Only the answer was lost: the hub has already shown the message here.
      if (messagesRef.current.some((m) => m.id === sendIds.failedId(place))) {
        sendIds.forget(place);
        taken.sent();
        return;
      }
      // A shell rejection is a string; a refusal made here (refuseOversize) an Error.
      const why = e instanceof Error ? e.message : String(e);
      const wait = slowmodeRetryAfter(why);
      setError(wait === null ? why : i18n.t("channel.slowmode_wait", { seconds: wait }));
      taken.putBack();
      // Back into the box it came from, which may no longer be the open one.
      const text = putTextBack(loadDraft(draftKey));
      saveDraft(draftKey, text);
      if (seq === openSeqRef.current) {
        setInputText(text);
        setReplyTarget((current) => current ?? reply);
      }
    }
  }

  // A voice message is one attachment and no text; it answers the reply
  // target like any message. Throws so the recorder can report it.
  async function handleSendVoice(file: File) {
    if (!selectedChannel) return;
    const reply = replyTarget;
    const uploaded = await uploadAttachment(selectedChannel.id, file, true);
    const msg = await invoke<Message>("send_message", {
      id: newId(),
      channelId: selectedChannel.id,
      content: "",
      attachmentIds: [uploaded.id],
      replyTo: reply?.id ?? null,
    });
    setReplyTarget(null);
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
  }

  async function handleSendAllianceMessage() {
    if (!selectedAllianceChannel || (!inputText.trim() && allianceFiles.files.length === 0)) return;
    const seq = openSeqRef.current;
    const taken = allianceFiles.take();
    const ok = await sendAllianceMessage(inputText, taken.files.map((f) => ({ file: f.file, asFile: f.asFile })));
    if (!ok) taken.putBack();
    if (ok) {
      taken.sent();
      if (seq === openSeqRef.current) setInputText("");
      const hubId = activeHubIdRef.current;
      if (hubId) clearDraft(allianceDraftKey(hubId, selectedAllianceChannel.alliance_id, selectedAllianceChannel.channel.channel_id));
    }
  }

  function startEditingMessage(m: Message) {
    setEditingMessageId(m.id);
    setEditingDraft(m.content);
  }

  function cancelEditingMessage() {
    setEditingMessageId(null);
    setEditingDraft("");
  }

  async function handleSaveEditedMessage() {
    if (!editingMessageId || !selectedChannel) return;
    const content = editingDraft.trim();
    if (!content) return;
    try {
      const updated = await invoke<Message>("edit_message", {
        channelId: selectedChannel.id,
        messageId: editingMessageId,
        content,
      });
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      cancelEditingMessage();
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleDeleteMessage(messageId: string) {
    if (!selectedChannel) return;
    if (!(await askConfirm({ title: i18n.t("confirm.delete_message"), confirmLabel: i18n.t("confirm.yes_delete"), danger: true }))) return;
    try {
      await invoke("delete_message", { channelId: selectedChannel.id, messageId });
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    } catch (e) {
      setError(String(e));
    }
  }

  async function toggleReaction(messageId: string, emoji: string) {
    if (!selectedChannel) return;
    const before = messages.find((m) => m.id === messageId)?.reactions;
    let optimisticMine = false;
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        const reactions = m.reactions ? [...m.reactions] : [];
        const idx = reactions.findIndex((r) => r.emoji === emoji);
        if (idx === -1) {
          reactions.push({ emoji, count: 1, me: true });
          optimisticMine = true;
        } else {
          const r = reactions[idx];
          if (r.me) {
            const next = { ...r, count: r.count - 1, me: false };
            if (next.count <= 0) reactions.splice(idx, 1);
            else reactions[idx] = next;
          } else {
            reactions[idx] = { ...r, count: r.count + 1, me: true };
            optimisticMine = true;
          }
        }
        return { ...m, reactions };
      })
    );
    try {
      if (optimisticMine) {
        await invoke("add_reaction", { channelId: selectedChannel.id, messageId, emoji });
      } else {
        await invoke("remove_reaction", { channelId: selectedChannel.id, messageId, emoji });
      }
    } catch (e) {
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions: before } : m)));
      setError(String(e));
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  async function markUnread(m: Message) {
    await invoke("mark_channel_read", { channelId: m.channel_id, messageId: m.id });
    const hubId = activeHubIdRef.current;
    if (hubId) bumpUnread(hubId, m.channel_id);
    markedUnreadRef.current = true;
    setFirstUnreadId(m.id);
  }

  function markRead() {
    if (!selectedChannel) return;
    invoke("mark_channel_read", { channelId: selectedChannel.id }).catch(() => {});
    const hubId = activeHubIdRef.current;
    if (hubId) clearUnread(hubId, selectedChannel.id);
    markedUnreadRef.current = false;
    setFirstUnreadId(null);
  }

  const scrollToMessage = useJumpToMessage({ channelId: selectedChannel?.id ?? null, items: messages, loadUntil, closeSearch });

  function closeSearch() {
    setSearchOpen(false);
    setSearchQuery("");
    setSearchResults(null);
  }

  function handleMessagesScroll() {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom < 120;
    if (atBottom !== stickToBottom) setStickToBottom(atBottom);
    if (atBottom && newWhileScrolledUp > 0) setNewWhileScrolledUp(0);
    if (atBottom && activeHubIdRef.current && selectedChannel) {
      clearFirstNotify(activeHubIdRef.current, selectedChannel.id);
    }
    loadOlderMessages();
  }

  function jumpToBottom() {
    const el = messagesContainerRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    setStickToBottom(true);
    setNewWhileScrolledUp(0);
  }

  return {
    messages,
    setMessages,
    inputText,
    setInputText,
    pendingFiles,
    allianceFiles,
    replyTarget,
    setReplyTarget,
    editingMessageId,
    editingDraft,
    setEditingDraft,
    stickToBottom,
    setStickToBottom,
    newWhileScrolledUp,
    setNewWhileScrolledUp,
    searchQuery,
    setSearchQuery,
    searchResults,
    setSearchResults,
    searchOpen,
    setSearchOpen,
    selectedChannel,
    selectedAllianceChannel,
    setSelectedAllianceChannel,
    allianceMessages,
    setAllianceMessages,
    mentionPingEnabled,
    setMentionPingEnabled,
    selectChannel,
    clearSelectedChannel,
    selectAllianceChannel,
    handleSend,
    handleSendSticker,
    handleSendVoice,
    handleSendAllianceMessage,
    handleSendAllianceVoice: sendAllianceVoice,
    handleSendAllianceSticker: sendAllianceSticker,
    startEditingMessage,
    cancelEditingMessage,
    handleSaveEditedMessage,
    handleDeleteMessage,
    toggleReaction,
    handleKeyDown,
    scrollToMessage,
    markUnread,
    markRead,
    firstUnreadId,
    closeSearch,
    handleMessagesScroll,
    jumpToBottom,
    messagesEndRef,
    messagesEndChannelRef,
    messagesContainerRef,
    messageInputRef,
    stickToBottomRef,
    selectedChannelForTypingRef,
  };
}
