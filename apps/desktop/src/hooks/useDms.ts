import { useState, useRef, useCallback, useEffect, useMemo, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import i18n, { refusalOf } from "@wavvon/i18n";
import { formatPubkey, sendIds } from "@wavvon/core";
import { dmPeerNames, identityErrorText, readFileAsB64, useDmDrafts, useDmReadMarks, useSending, useUnopenedDms, type DmItemMessage, type DmSecurityState, type EncryptionWarning } from "@wavvon/ui";
import { MAX_ATTACHMENT_BYTES } from "../constants";
import { dmNotices, onDmNotice, onIdentityStatus, NO_HOME_HUB, NOT_ON_HOME_HUB } from "../identity/status";
import { answerGuardianInvite, checkGuardianAnswers, guardianAnswers as readGuardianAnswers, onGuardianInvitesChanged } from "../identity/guardianInvites";
import type { Conversation, DmMessage, DmMessageFull, Attachment } from "../types";

/** A stored message as the shell returns it: `unreadable` names the i18n key
 *  for an encrypted message this device could not open. */
type ShellDmMessage = DmMessageFull & { unreadable?: string | null };

/** The refusals the user reads, in words (the shell returns codes). */
function presentDmError(e: unknown): string {
  const code = String(e);
  switch (code) {
    case "dm:no_peer": return i18n.t("dm.encryption_warning.no_peer");
    case "dm:peer_changed": return i18n.t("dm.encryption_warning.peer_changed");
    case "dm:identity_conflict": return i18n.t("dm.identity_conflict.send_refused");
    case NO_HOME_HUB:
    case NOT_ON_HOME_HUB: return i18n.t("identity.needs_home_hub");
    case "no_home_hub":
    case "dm:recipient_has_no_home_hub": return i18n.t("dm.no_home_hub");
    default: return refusalOf(code)?.code === "no_home_hub_of_that_master" ? i18n.t("dm.home_hub_down") : code;
  }
}


export interface DmsParams {
  /** Scopes what this hook stores on the device to the account. */
  accountId: string | null;
  publicKeyRef: RefObject<string | null>;
  selectedConversationForTypingRef: RefObject<Conversation | null>;
  setError: (msg: string) => void;
  clearAllDmTyping: () => void;
  // DM unread lives with channel unread in the shared useUnreadCounts, not
  // here: web has always kept the two together, and one owner is what lets
  // the tray badge and the document title see the whole picture.
  unreadDms: Record<string, boolean>;
  setUnreadDms: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
}

export interface DmsReturn {
  view: "channels" | "dms";
  setView: (v: "channels" | "dms") => void;
  viewRef: RefObject<"channels" | "dms">;
  conversations: Conversation[];
  setConversations: (updater: Conversation[] | ((prev: Conversation[]) => Conversation[])) => void;
  conversationsRef: RefObject<Conversation[]>;
  selectedConversation: Conversation | null;
  setSelectedConversation: (conv: Conversation | null) => void;
  selectedConversationIdRef: RefObject<string | null>;
  dmMessages: Record<string, DmMessage[]>;
  encryptionWarning: EncryptionWarning | null;
  setEncryptionWarning: React.Dispatch<React.SetStateAction<EncryptionWarning | null>>;
  loadConversations: () => Promise<void>;
  selectConversation: (conv: Conversation) => Promise<void>;
  startDmWith: (targetKey: string, targetHubUrl?: string | null, name?: string | null) => Promise<void>;
  /** Starts a DM with someone who may be a stranger to the active hub, such as
   *  someone met in an allied hub's channel: `via` says where they live. */
  handleStartConversation: (
    pubkey: string,
    via?: { hubUrl: string; identityId: string; displayName?: string | null },
  ) => Promise<void>;
  /** Names of DM peers who are not members of the hub being viewed. */
  peerNames: Record<string, string>;
  /** The open conversation's box; every conversation keeps its own. */
  inputText: string;
  setInputText: (text: string) => void;
  pendingAttachments: Attachment[];
  setPendingAttachments: (attachments: Attachment[]) => void;
  attachFiles: (files: ArrayLike<File> | null) => Promise<void>;
  handleSendDm: () => Promise<void>;
  /** A message is on its way. */
  sending: boolean;
  /** What the open conversation shows about devices: an identity conflict,
   *  devices left out because their key changed, and the device notices
   *  (multi-device-dms.md §7). */
  dmSecurity: DmSecurityState | null;
  handleAcceptIdentity: (identityId: string) => Promise<void>;
  handleAcceptDevice: (identityId: string, deviceId: string) => Promise<void>;
  /** How this identity answered each friend who asked it to be a recovery guardian. */
  guardianAnswers: ReturnType<typeof readGuardianAnswers>;
  handleGuardianAnswer: (inviterId: string, accept: boolean, invitedAt: number) => Promise<void>;
  /** Sends a poll, vote, event or answer, encrypted or not at all. */
  handleSendItem: (conversationId: string, item: DmItemMessage) => Promise<void>;
  handleSendVoice: (file: File) => Promise<void>;
  onDmEvent: (conversationId: string, msg: DmMessage) => void;
  onDmHubStatus: (hubId: string, connected: boolean) => void;
  /** No home hub of the other person took a message of ours. */
  onDmDeliveryFailed: (conversationId: string) => void;
  onDmMemberChanged: (payload: {
    hub_id: string;
    conversation_id: string;
    added: string[];
    removed: string[];
  }) => void;
}

export function useDms({
  accountId,
  publicKeyRef,
  selectedConversationForTypingRef,
  setError,
  clearAllDmTyping,
  unreadDms,
  setUnreadDms,
}: DmsParams): DmsReturn {
  const [view, setViewState] = useState<"channels" | "dms">("channels");
  const viewRef = useRef<"channels" | "dms">("channels");

  function setView(v: "channels" | "dms") {
    setViewState(v);
    viewRef.current = v;
  }

  const [conversations, setConversationsState] = useState<Conversation[]>([]);
  const conversationsRef = useRef<Conversation[]>([]);

  function setConversations(updater: Conversation[] | ((prev: Conversation[]) => Conversation[])) {
    setConversationsState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      conversationsRef.current = next;
      return next;
    });
  }

  const [selectedConversation, setSelectedConversationState] = useState<Conversation | null>(null);
  const selectedConversationIdRef = useRef<string | null>(null);

  function setSelectedConversation(conv: Conversation | null) {
    setSelectedConversationState(conv);
    selectedConversationIdRef.current = conv?.id ?? null;
    selectedConversationForTypingRef.current = conv;
  }

  const [dmMessages, setDmMessages] = useState<Record<string, DmMessage[]>>({});
  const [encryptionWarning, setEncryptionWarning] = useState<EncryptionWarning | null>(null);
  const [dmSecurity, setDmSecurity] = useState<DmSecurityState | null>(null);

  const lookingAt = (id: string) => viewRef.current === "dms" && selectedConversationIdRef.current === id;
  const { sending, run: runSend } = useSending();
  const checkUnopened = useUnopenedDms<ShellDmMessage>({
    storageKey: `wavvon:acct:${accountId ?? ""}:wavvon.dmUnopenedTold`,
    me: publicKeyRef.current,
    readAgain: (conversationId, sender) => invoke<ShellDmMessage[]>("get_dm_messages", { conversationId, freshDevicesOf: sender }),
    tell: (conversationId, ids) =>
      sendIds.send(`dm-item/${conversationId}`, ids, (id) =>
        invoke("send_dm_item", { id, conversationId, content: i18n.t("dm.items.unopened_content"), poll: null, event: null, sticker: null, unopened: ids })),
  });
  const marks = useDmReadMarks({
    storageKey: `wavvon:acct:${accountId ?? ""}:wavvon.dmReadUpTo`,
    me: publicKeyRef.current,
    conversations,
    newestMessages: async (conversationId) => {
      const messages = await invoke<ShellDmMessage[]>("get_dm_messages", { conversationId, limit: 20 });
      void checkUnopened(conversationId, messages);
      return messages;
    },
    isLooking: lookingAt,
    setUnreadDms,
  });
  // The event listeners are registered once: they reach this account's marks here.
  const marksRef = useRef(marks);
  marksRef.current = marks;

  // The home hubs are where the conversations are: read as soon as they are
  // known, so what came while the app was closed is counted.
  const homeHubsRef = useRef("");
  useEffect(() => onIdentityStatus((s) => {
    const hubs = s?.homeHubs?.length ? `${s.identityId} ${s.homeHubs.join(" ")}` : "";
    if (hubs === homeHubsRef.current) return;
    homeHubsRef.current = hubs;
    if (hubs) invoke<Conversation[]>("list_conversations").then(setConversations).catch(() => { homeHubsRef.current = ""; });
  }), []);

  // Asked again on every message and device notice, so a change while the
  // conversation is open shows without a reload.
  async function checkSecurity(conv: Conversation) {
    try {
      const state = await invoke<Omit<DmSecurityState, "notices">>("dm_security_state", { members: conv.members });
      const all = dmNotices();
      const me = publicKeyRef.current ?? "";
      const notices = [...(state.peer ? (all[state.peer] ?? []) : []), ...(all[me] ?? [])].sort((a, b) => a.at - b.at);
      if (selectedConversationIdRef.current === conv.id) setDmSecurity({ ...state, notices });
    } catch {
      // no home hub, or offline: sending checks again and says why
    }
  }

  useEffect(() => onDmNotice(() => {
    const id = selectedConversationIdRef.current;
    const conv = id ? conversationsRef.current.find((c) => c.id === id) : undefined;
    if (conv) void checkSecurity(conv);
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function accept(run: () => Promise<unknown>) {
    try {
      await run();
      const id = selectedConversationIdRef.current;
      const conv = id ? conversationsRef.current.find((c) => c.id === id) : undefined;
      if (conv) await checkSecurity(conv);
    } catch (e) {
      setError(presentDmError(e));
    }
  }

  const handleAcceptIdentity = (identityId: string) => accept(() => invoke("dm_accept_identity", { identityId }));
  const handleAcceptDevice = (identityId: string, deviceId: string) =>
    accept(() => invoke("dm_accept_device", { identityId, deviceId }));

  async function loadConversations() {
    try {
      const c = await invoke<Conversation[]>("list_conversations");
      setConversations(c);
    } catch (e) {
      setError(String(e));
    }
  }

  // The stored log is the source of truth: it carries the decrypted text,
  // while a live `dm` frame for an encrypted message holds only the
  // "[encrypted]" placeholder.
  async function loadHistory(conversationId: string) {
    try {
      showLog(conversationId, await invoke<ShellDmMessage[]>("get_dm_messages", { conversationId }));
    } catch (e) {
      setError(presentDmError(e));
    }
  }

  function showLog(conversationId: string, history: ShellDmMessage[]) {
    setDmMessages((prev) => ({
      ...prev,
      [conversationId]: history.map((m) => ({
        id: m.id,
        sender: m.sender,
        sender_name: m.sender_name,
        content: m.unreadable ? i18n.t(m.unreadable) : m.content,
        timestamp: m.created_at,
        attachments: m.attachments,
        is_encrypted: m.is_encrypted,
        delivery_failed: m.delivery_failed,
        unopened: m.unopened,
        guardian: m.guardian,
        poll: m.poll,
        event: m.event,
        sticker: m.sticker,
      })),
    }));
    if (lookingAt(conversationId)) marksRef.current.markRead(conversationId, history);
    void checkUnopened(conversationId, history).then((again) => { if (again) showLog(conversationId, again); });
  }

  const [guardianAnswers, setGuardianAnswers] = useState(readGuardianAnswers);
  useEffect(() => onGuardianInvitesChanged(() => setGuardianAnswers(readGuardianAnswers())), []);
  // They are kept per account, and which one this is comes with the first status.
  useEffect(() => onIdentityStatus(() => setGuardianAnswers(readGuardianAnswers())), []);
  // An answer that came while this device was closed.
  useEffect(() => { void checkGuardianAnswers().catch(() => {}); }, [accountId]);

  /** Errors reach the card, which shows them; the log reloads to show the answer sent. */
  async function handleGuardianAnswer(inviterId: string, accept: boolean, invitedAt: number) {
    const id = selectedConversationIdRef.current;
    if (!id) return;
    await answerGuardianInvite(id, inviterId, accept, invitedAt);
    void loadHistory(id);
  }

  async function handleSendItem(conversationId: string, item: DmItemMessage) {
    await sendIds.send(`dm-item/${conversationId}`, item, (id) => invoke("send_dm_item", {
      id,
      conversationId,
      content: item.content,
      poll: item.poll ?? null,
      event: item.event ?? null,
      sticker: item.sticker ?? null,
    })).catch((e: unknown) => {
      throw new Error(String(e) === "dm:recipient_has_no_devices" ? i18n.t("dm.items.no_devices") : presentDmError(e));
    });
    void loadHistory(conversationId);
  }

  async function selectConversation(conv: Conversation) {
    setSelectedConversation(conv);
    setDmSecurity(null);
    void checkSecurity(conv);
    clearAllDmTyping();
    marksRef.current.markRead(conv.id);
    await loadHistory(conv.id);
  }

  const peerNamesKey = `wavvon.dmPeerNames.${accountId ?? ""}`;
  const [peerNames, setPeerNames] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem(peerNamesKey) ?? "{}") as Record<string, string>;
    } catch {
      return {};
    }
  });

  function rememberPeerName(pubkey: string, name: string) {
    setPeerNames((prev) => {
      const next = { ...prev, [pubkey]: name };
      localStorage.setItem(peerNamesKey, JSON.stringify(next));
      return next;
    });
  }

  async function startDmWith(targetKey: string, targetHubUrl?: string | null, name?: string | null) {
    if (name) rememberPeerName(targetKey, name);
    await openDm(targetKey, targetHubUrl ? { [targetKey]: targetHubUrl } : {});
  }

  async function handleStartConversation(
    pubkey: string,
    via?: { hubUrl: string; identityId: string; displayName?: string | null },
  ) {
    if (via?.displayName) rememberPeerName(pubkey, via.displayName);
    await openDm(via?.identityId ?? pubkey, via ? { [via.identityId]: via.hubUrl } : {});
  }

  // Where a person on another hub is reached, kept so that a conversation
  // made again on another home hub (Wavvon-server#695) still delivers.
  const peerHubsKey = `wavvon:acct:${accountId ?? ""}:wavvon.dmPeerHubs`;
  function peerHubs(): Record<string, string> {
    try {
      return JSON.parse(localStorage.getItem(peerHubsKey) ?? "{}") as Record<string, string>;
    } catch {
      return {};
    }
  }

  async function openDm(targetKey: string, memberHubs: Record<string, string>) {
    if (Object.keys(memberHubs).length > 0) {
      try { localStorage.setItem(peerHubsKey, JSON.stringify({ ...peerHubs(), ...memberHubs })); } catch { /* storage full */ }
    }
    try {
      const conv = await invoke<Conversation>("create_conversation", {
        members: [targetKey],
        memberHubs,
      });
      setConversations((prev) => {
        if (prev.some((c) => c.id === conv.id)) return prev;
        return [...prev, conv];
      });
      await selectConversation(conv);
      setView("dms");
    } catch (e) {
      setError(identityErrorText(presentDmError(e)));
      // Direct messages say why there are none and offer the choice.
      if (String(e) === NO_HOME_HUB) setView("dms");
    }
  }

  const { draft, setText, setAttachments, attachFiles, clearDraft } =
    useDmDrafts(selectedConversation?.id ?? null, MAX_ATTACHMENT_BYTES, setError);

  // Resolved by whichever button the user presses in EncryptionWarningModal.
  function confirmUnencrypted(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      setEncryptionWarning({
        onConfirm: () => { setEncryptionWarning(null); resolve(true); },
        onCancel: () => { setEncryptionWarning(null); resolve(false); },
      });
    });
  }

  async function handleSendDm() {
    const { text, attachments } = draft;
    if (!text.trim() && attachments.length === 0) return;
    await runSend(() => sendNow(text, attachments, true));
  }

  /** A recorded voice message: a message of its own, whatever is in the box stays there. */
  async function handleSendVoice(file: File) {
    const data_b64 = await readFileAsB64(file);
    await runSend(() => sendNow("", [{ name: file.name, mime: file.type || "audio/webm", data_b64 }], false));
  }

  async function sendNow(content: string, attachments: { name: string; mime: string; data_b64: string }[], fromBox: boolean) {
    const convId = selectedConversationIdRef.current;
    const conv = convId ? conversationsRef.current.find((c) => c.id === convId) ?? null : null;
    if (!conv) return;
    const send = (id: string, allowPlaintext: boolean) => invoke("send_dm", {
      id,
      conversationId: conv.id,
      members: conv.members,
      memberHubs: peerHubs(),
      content,
      attachments: attachments.length > 0 ? attachments : undefined,
      allowPlaintext,
    });

    // The shell encrypts to every device of both identities. Only a peer with
    // no device at all is offered the clear path, and only after asking: a
    // lookup that merely failed is another error and never sends in the
    // clear. A refused send leaves what was typed in the box.
    try {
      const sent = await sendIds.send(`dm/${conv.id}`, [content, attachments], async (id) => {
        try {
          await send(id, false);
        } catch (e) {
          if (String(e) !== "dm:recipient_has_no_devices") throw e;
          if (!(await confirmUnencrypted())) return false;
          await send(id, true);
        }
        return true;
      });
      if (!sent) return;
    } catch (e) {
      void checkSecurity(conv);
      setError(presentDmError(e));
      return;
    }
    if (fromBox) clearDraft(conv.id);
    // The hub sends a DM to the sender's other connections, not to this one.
    void loadHistory(conv.id);
  }

  // What came while a hub's socket was down never comes over it.
  const droppedHubs = useRef(new Set<string>());
  function onDmHubStatus(hubId: string, connected: boolean) {
    if (!connected) droppedHubs.current.add(hubId);
    else if (droppedHubs.current.delete(hubId)) {
      marksRef.current.askAgain();
      invoke<Conversation[]>("list_conversations").then(setConversations).catch(() => {});
      const open = selectedConversationIdRef.current;
      if (open) void loadHistory(open);
    }
  }

  // Neither handler looks at which hub is open: conversations live on the home
  // hubs, and their events come from there.
  const onDmEvent = useCallback(
    (conversationId: string, msg: DmMessage) => {
      // Sent from another device of ours: it may answer what is unread here.
      if (msg.sender === publicKeyRef.current) marksRef.current.askAgain(conversationId);
      else marksRef.current.received(conversationId, msg.timestamp ?? Infinity, msg.message_id ?? undefined);
      // The home hub may have learned the sender's new name with this message.
      invoke<Conversation[]>("list_conversations").then(setConversations).catch(() => {});
      // A friend's answer to a guardian invitation arrives as a DM like any other.
      void checkGuardianAnswers(conversationId).catch(() => {});
      // Reload the open conversation instead of appending the frame, as web
      // does: an encrypted DM arrives as a placeholder only.
      if (selectedConversationIdRef.current === conversationId) {
        const open = conversationsRef.current.find((c) => c.id === conversationId);
        if (open) void checkSecurity(open);
        void loadHistory(conversationId);
      }
    },
    [publicKeyRef]
  );

  function onDmDeliveryFailed(conversationId: string) {
    const conv = conversationsRef.current.find((c) => c.id === conversationId);
    const peer = conv?.members.find((m) => m !== publicKeyRef.current);
    const names = dmPeerNames(conversationsRef.current, peerNames);
    setError(i18n.t("dm.not_delivered", { name: peer ? names[peer] ?? formatPubkey(peer) : i18n.t("notify.someone") }));
    marksRef.current.undelivered(conversationId);
    if (selectedConversationIdRef.current === conversationId) void loadHistory(conversationId);
  }

  const onDmMemberChanged = useCallback(
    (payload: {
      hub_id: string;
      conversation_id: string;
      added: string[];
      removed: string[];
    }) => {
      const myKey = publicKeyRef.current;
      if (myKey && payload.removed.includes(myKey)) {
        if (selectedConversationIdRef.current === payload.conversation_id) {
          setSelectedConversation(null);
        }
      }
      void loadConversations();
    },
    [publicKeyRef]
  );

  const allPeerNames = useMemo(() => dmPeerNames(conversations, peerNames), [conversations, peerNames]);

  return {
    view,
    setView,
    viewRef,
    conversations,
    setConversations,
    conversationsRef,
    selectedConversation,
    setSelectedConversation,
    selectedConversationIdRef,
    dmMessages,
    encryptionWarning,
    setEncryptionWarning,
    loadConversations,
    selectConversation,
    startDmWith,
    handleStartConversation,
    peerNames: allPeerNames,
    inputText: draft.text,
    setInputText: (text: string) => {
      if (!text && selectedConversation) sendIds.forget(`dm/${selectedConversation.id}`);
      setText(text);
    },
    pendingAttachments: draft.attachments,
    setPendingAttachments: setAttachments,
    attachFiles,
    handleSendDm,
    dmSecurity,
    handleAcceptIdentity,
    handleAcceptDevice,
    guardianAnswers,
    handleGuardianAnswer,
    handleSendItem,
    handleSendVoice,
    onDmEvent,
    onDmHubStatus,
    onDmMemberChanged,
    onDmDeliveryFailed,
    sending,
  };
}
