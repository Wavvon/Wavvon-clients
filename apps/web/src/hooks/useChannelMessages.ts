import { fileKey, newId, sendIds, slowmodeRetryAfter } from "@wavvon/core";
import i18n from "@wavvon/i18n";
import { useEffect, useRef, useState } from "react";
import {
  getMessages,
  sendMessage,
  editMessage,
  deleteMessage,
  addReaction,
  removeReaction,
  searchMessages,
  markChannelRead,
  subscribeChannel,
  uploadFile,
} from "@platform";
import { alliancePlace, askConfirm, firstUnreadId as findFirstUnread, hubErrorText, takeText, useArrivedDraft, useJumpToMessage, useOlderPages, usePendingFiles } from "@wavvon/ui";
import { saveDraft, loadDraft, clearDraft, allianceDraftKey } from "../utils/drafts";
import type { SelectedAllianceChannel } from "./useAlliances";
import type { Channel, Message, Attachment, AllianceInfo, AllianceSharedChannel } from "@shared/types";

export interface UseChannelMessagesParams {
  activeHubId: string | null;
  view: "channels" | "dms";
  setView: (v: "channels" | "dms") => void;
  // App-side navigation on entering a channel/alliance channel (deselect the
  // DM conversation) — `setSelectedConversation` itself lives in useDms,
  // which is wired to accept `setSelectedChannel` from this hook the same
  // way, so one of the two directions has to go through a callback.
  clearConversationSelection: () => void;
  clearUnread: (hubId: string, channelId: string) => void;
  bumpUnread: (hubId: string, channelId: string) => void;
  publicKey: string | null;
  selectedAllianceChannel: SelectedAllianceChannel | null;
  allianceMessages: Message[];
  clearSelectedAllianceChannel: () => void;
  selectAllianceChannel: (alliance: AllianceInfo, channel: AllianceSharedChannel) => Promise<void>;
  sendAllianceMessage: (content: string, files?: { file: File; asFile: boolean }[]) => Promise<boolean>;
  sendAllianceVoice: (file: File) => Promise<void>;
  /** A message of the user's own just reached the hub. */
  onMessageSent?: () => void;
  onError: (msg: string) => void;
}

// Channel message state (composer, edit/reply/attachment drafts, search,
// permalink scroll-to) plus the channel-selection state it's scoped to.
// selectedChannelRef/selectedChannelIdRef are exposed for the WS handler
// registry, typing indicators, and loadHubData (which stays in App.tsx) to
// read — same ref objects every consumer already relied on before this hook
// existed.
export function useChannelMessages({
  activeHubId, view, setView, clearConversationSelection, clearUnread, bumpUnread, publicKey,
  selectedAllianceChannel, allianceMessages, clearSelectedAllianceChannel, selectAllianceChannel, sendAllianceMessage, sendAllianceVoice,
  onMessageSent, onError,
}: UseChannelMessagesParams) {
  const [selectedChannel, setSelectedChannel] = useState<Channel | null>(null);
  const selectedChannelRef = useRef<Channel | null>(null);
  const selectedChannelIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    selectedChannelRef.current = selectedChannel;
    selectedChannelIdRef.current = selectedChannel?.id;
  }, [selectedChannel]);

  const [messages, setMessages] = useState<Message[]>([]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [inputText, setInputText] = useState("");
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState("");
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const pendingFiles = usePendingFiles(selectedChannel?.id ?? null);
  const allianceFiles = usePendingFiles(
    selectedAllianceChannel ? `alliance:${selectedAllianceChannel.alliance_id}/${selectedAllianceChannel.channel.channel_id}` : null,
  );
  const [stickToBottom, setStickToBottom] = useState(true);
  const [newWhileScrolledUp, setNewWhileScrolledUp] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Message[] | null>(null);
  const [firstNotifyingMessageId, setFirstNotifyingMessageId] = useState<string | null>(null);
  const [firstUnreadId, setFirstUnreadId] = useState<string | null>(null);
  // Set by "Mark as unread": leaving the channel must not mark it read again.
  const markedUnreadRef = useRef(false);

  // Back from the direct messages: what came to the open channel is seen now.
  useEffect(() => {
    if (view !== "channels" || !selectedChannel || !activeHubId || markedUnreadRef.current) return;
    clearUnread(activeHubId, selectedChannel.id);
    markChannelRead(selectedChannel.id).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const messagesEndChannelRef = useRef<HTMLLIElement | null>(null);
  const messagesContainerRef = useRef<HTMLOListElement | null>(null);
  const messageInputRef = useRef<HTMLInputElement | null>(null);

  const { loadOlder: loadOlderMessages, loadUntil } = useOlderPages({
    containerRef: messagesContainerRef,
    items: messages,
    setItems: setMessages,
    fetchOlder: (beforeId) => getMessages(selectedChannel!.id, beforeId),
    resetKey: selectedChannel?.id ?? null,
  });

  useEffect(() => {
    if (!selectedChannel) {
      setSearchResults(null);
      return;
    }
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    let cancelled = false;
    const handle = setTimeout(async () => {
      try {
        const r = await searchMessages(selectedChannel.id, q);
        if (!cancelled) setSearchResults(r);
      } catch (e) {
        if (!cancelled) onError(hubErrorText(e instanceof Error ? e.message : String(e)));
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [searchQuery, selectedChannel]);

  const handleScrollToMessage = useJumpToMessage({ channelId: selectedChannel?.id ?? null, items: messages, loadUntil, closeSearch: handleCloseSearch });

  async function handleSelectChannel(ch: Channel) {
    // Whatever arrived while the channel was open was read there.
    const prev = selectedChannelRef.current;
    if (prev && prev.id !== ch.id && !markedUnreadRef.current) markChannelRead(prev.id).catch(() => {});
    markedUnreadRef.current = false;
    setFirstUnreadId(null);
    setSelectedChannel(ch);
    clearConversationSelection();
    clearSelectedAllianceChannel();
    setView("channels");
    setMessages([]);
    setReplyTarget(null);
    setEditingMessageId(null);
    if (activeHubId) {
      clearUnread(activeHubId, ch.id);
      setInputText(loadDraft(`${activeHubId}/${ch.id}`));
    } else {
      setInputText("");
    }
    const marker = markChannelRead(ch.id).catch(() => null);
    // Channels created after the WS connected are not in the hub's
    // auto-subscribe set; subscribing is idempotent for the rest.
    subscribeChannel(ch.id).catch(() => {});
    try {
      const msgs = await getMessages(ch.id);
      // Another channel was opened before this one answered.
      if (selectedChannelIdRef.current !== ch.id) return;
      setMessages(msgs);
      const readUpTo = await marker;
      if (selectedChannelIdRef.current !== ch.id) return;
      setFirstUnreadId(findFirstUnread(msgs, readUpTo, publicKey));
      setStickToBottom(true);
      setNewWhileScrolledUp(0);
    } catch {}
  }

  function handleSelectAllianceChannel(alliance: AllianceInfo, channel: AllianceSharedChannel) {
    setSelectedChannel(null);
    clearConversationSelection();
    setView("channels");
    setInputText(activeHubId ? loadDraft(allianceDraftKey(activeHubId, alliance.id, channel.channel_id)) : "");
    setReplyTarget(null);
    setEditingMessageId(null);
    void selectAllianceChannel(alliance, channel);
  }

  async function handleSendAllianceMessage() {
    if (!selectedAllianceChannel || (!inputText.trim() && allianceFiles.files.length === 0)) return;
    // Clear on success only: this used to empty the box first, so a refused
    // send (an alliance revoked, a hub down) took the message with it.
    const taken = allianceFiles.take();
    const ok = await sendAllianceMessage(inputText, taken.files.map((f) => ({ file: f.file, asFile: f.asFile })));
    if (!ok) taken.putBack();
    if (ok) {
      taken.sent();
      setInputText("");
      if (activeHubId) clearDraft(allianceDraftKey(activeHubId, selectedAllianceChannel.alliance_id, selectedAllianceChannel.channel.channel_id));
    }
  }

  async function handleSend() {
    if (!selectedChannel || (!inputText.trim() && pendingFiles.files.length === 0)) return;
    const text = inputText.trim();
    const taken = pendingFiles.take();
    const draftKey = `${activeHubId}/${selectedChannel.id}`;
    const putTextBack = takeText(draftKey, text);
    setInputText("");
    clearDraft(draftKey);
    const place = `channel/${selectedChannel.id}`;
    try {
      const sent = await sendIds.send(place, [text, taken.files.map((f) => fileKey(f.file)), replyTarget?.id], async (id) => {
        const uploaded = await Promise.all(
          taken.files.map((f) => uploadFile(selectedChannel.id, f.file, f.asFile)),
        );
        return sendMessage(id, selectedChannel.id, text, uploaded.length ? uploaded.map((a) => a.id) : undefined, replyTarget?.id);
      }, true);
      // Render what the hub stored instead of waiting for the socket to echo
      // it: a message sent while the socket is down or still reconnecting was
      // accepted (201) and then vanished from its own author view until the
      // next channel load. The id dedupe is the one the socket handler
      // already applies, so the echo is a no-op when it arrives.
      if (sent && sent.channel_id === selectedChannelIdRef.current) {
        setMessages((prev) => prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]);
      }
      taken.sent();
      setReplyTarget((current) => (current?.id === replyTarget?.id ? null : current));
      onMessageSent?.();
    } catch (e) {
      // Only the answer was lost: the hub has already shown the message here.
      if (messagesRef.current.some((m) => m.id === sendIds.failedId(place))) {
        sendIds.forget(place);
        taken.sent();
        setReplyTarget((current) => (current?.id === replyTarget?.id ? null : current));
        onMessageSent?.();
        return;
      }
      taken.putBack();
      const message = e instanceof Error ? e.message : String(e);
      const wait = slowmodeRetryAfter(message);
      onError(wait === null ? message : i18n.t("channel.slowmode_wait", { seconds: wait }));
      // Nothing here can raise a toast, so put the text back rather than
      // dropping it silently — a rejected send (rate limit, hub down) left
      // the composer empty and the words gone. Back into the box it came from,
      // which may no longer be the open one.
      const unsent = putTextBack(loadDraft(draftKey));
      saveDraft(draftKey, unsent);
      if (selectedChannelIdRef.current === selectedChannel.id) setInputText(unsent);
    }
  }

  // A voice message is one attachment and no text; it answers the reply
  // target like any message. Throws so the recorder can report it.
  async function handleSendVoice(file: File) {
    if (!selectedChannel) return;
    const channelId = selectedChannel.id;
    const uploaded = await uploadFile(channelId, file, true);
    const sent = await sendMessage(newId(), channelId, "", [uploaded.id], replyTarget?.id);
    if (sent && sent.channel_id === selectedChannelIdRef.current) {
      setMessages((prev) => prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]);
    }
    setReplyTarget(null);
    onMessageSent?.();
  }

  // Throws so the sticker picker can say why: it owns the error wording.
  async function handleSendSticker(channelId: string, stickerId: string) {
    const place = `sticker/${channelId}`;
    // Failed, and yet it is there: picking it again is another one.
    if (messagesRef.current.some((m) => m.id === sendIds.failedId(place))) sendIds.forget(place);
    try {
      const sent = await sendIds.send(place, stickerId, (id) => sendMessage(id, channelId, "", undefined, undefined, stickerId));
      if (sent && sent.channel_id === selectedChannelIdRef.current) {
        setMessages((prev) => prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]);
      }
    } catch (e) {
      // Only the answer was lost: the hub has already shown the sticker here.
      if (!messagesRef.current.some((m) => m.id === sendIds.failedId(place))) throw e;
      sendIds.forget(place);
    }
    onMessageSent?.();
  }

  async function handleSaveEdit() {
    if (!editingMessageId || !editingDraft.trim() || !selectedChannel) return;
    try {
      await editMessage(selectedChannel.id, editingMessageId, editingDraft.trim());
      setEditingMessageId(null);
      setEditingDraft("");
    } catch (e) {
      onError(hubErrorText(e instanceof Error ? e.message : String(e)));
    }
  }

  function handleCancelEdit() { setEditingMessageId(null); setEditingDraft(""); }

  function handleStartEdit(msg: Message) {
    setEditingMessageId(msg.id);
    setEditingDraft(msg.content);
  }

  async function handleMarkUnread(m: Message) {
    await markChannelRead(m.channel_id, m.id);
    if (activeHubId) bumpUnread(activeHubId, m.channel_id);
    markedUnreadRef.current = true;
    setFirstUnreadId(m.id);
  }

  function handleMarkRead() {
    if (!selectedChannel) return;
    markChannelRead(selectedChannel.id).catch(() => {});
    if (activeHubId) clearUnread(activeHubId, selectedChannel.id);
    markedUnreadRef.current = false;
    setFirstUnreadId(null);
  }

  async function handleDeleteMessage(msgId: string) {
    if (!selectedChannel) return;
    if (!(await askConfirm({ title: i18n.t("confirm.delete_message"), confirmLabel: i18n.t("confirm.yes_delete"), danger: true }))) return;
    try {
      await deleteMessage(selectedChannel.id, msgId);
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
    } catch (e) {
      onError(hubErrorText(e instanceof Error ? e.message : String(e)));
    }
  }

  async function handleToggleReaction(msgId: string, emoji: string) {
    if (!selectedChannel) return;
    const msg = messages.find((m) => m.id === msgId);
    const existing = msg?.reactions?.find((r) => r.emoji === emoji);
    try {
      if (existing?.me) await removeReaction(selectedChannel.id, msgId, emoji);
      else await addReaction(selectedChannel.id, msgId, emoji);
    } catch (e) {
      onError(hubErrorText(e instanceof Error ? e.message : String(e)));
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void handleSend(); }
    if (e.key === "Escape") { setReplyTarget(null); setEditingMessageId(null); }
  }

  function handleJumpToBottom() {
    messagesEndChannelRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    setStickToBottom(true);
    setNewWhileScrolledUp(0);
  }

  function handleMessagesScroll() {
    const el = messagesContainerRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    setStickToBottom(atBottom);
    if (atBottom) setNewWhileScrolledUp(0);
    loadOlderMessages();
  }

  const boxPlace = selectedChannel
    ? `channel/${selectedChannel.id}`
    : selectedAllianceChannel ? alliancePlace(selectedAllianceChannel.alliance_id, selectedAllianceChannel.channel.channel_id) : null;
  useArrivedDraft(boxPlace, inputText, selectedChannel ? messages : allianceMessages, selectedChannel ? pendingFiles.files.length : allianceFiles.files.length, () => handleInputTextChange(""));

  function handleInputTextChange(v: string) {
    setInputText(v);
    if (!v && boxPlace) sendIds.forget(boxPlace);
    if (!activeHubId) return;
    if (selectedChannel) saveDraft(`${activeHubId}/${selectedChannel.id}`, v);
    else if (selectedAllianceChannel) saveDraft(allianceDraftKey(activeHubId, selectedAllianceChannel.alliance_id, selectedAllianceChannel.channel.channel_id), v);
  }

  function handleCloseSearch() {
    setSearchOpen(false);
    setSearchResults(null);
    setSearchQuery("");
  }

  return {
    selectedChannel, setSelectedChannel, selectedChannelRef, selectedChannelIdRef,
    messages, setMessages,
    inputText, setInputText,
    editingMessageId, setEditingMessageId,
    editingDraft, setEditingDraft,
    replyTarget, setReplyTarget,
    pendingFiles,
    stickToBottom, setStickToBottom,
    newWhileScrolledUp, setNewWhileScrolledUp,
    searchOpen, setSearchOpen,
    searchQuery, setSearchQuery,
    searchResults, setSearchResults,
    firstNotifyingMessageId, setFirstNotifyingMessageId,
    messagesEndRef, messagesEndChannelRef, messagesContainerRef, messageInputRef,
    handleScrollToMessage,
    handleMarkUnread,
    handleMarkRead,
    firstUnreadId,
    handleSelectChannel,
    handleSelectAllianceChannel,
    handleSendAllianceMessage,
    handleSendAllianceVoice: sendAllianceVoice,
    allianceFiles,
    handleSend,
    handleSendSticker,
    handleSaveEdit,
    handleCancelEdit,
    handleStartEdit,
    handleDeleteMessage,
    handleToggleReaction,
    handleKeyDown,
    handleJumpToBottom,
    handleSendVoice,
    handleMessagesScroll,
    handleInputTextChange,
    handleCloseSearch,
  };
}

export type ChannelMessagesReturn = ReturnType<typeof useChannelMessages>;
