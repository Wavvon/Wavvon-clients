import { useState, useRef, useCallback, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { checkDmPeer, useDmDrafts, type EncryptionWarning } from "@wavvon/ui";
import { MAX_ATTACHMENT_BYTES } from "../constants";
import type { Conversation, DmMessage, DmMessageFull, Attachment, Hub } from "../types";


export interface DmsParams {
  /** Scopes what this hook stores on the device to the account. */
  accountId: string | null;
  publicKeyRef: RefObject<string | null>;
  activeHubIdRef: RefObject<string | null>;
  selectedConversationForTypingRef: RefObject<Conversation | null>;
  getActiveHub: () => Hub | undefined;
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
  startDmWith: (targetKey: string, targetHubUrl?: string | null) => Promise<void>;
  /** Starts a DM with someone who may be a stranger to the active hub, such as
   *  a person on an allied hub's People list: `via` says where they live. */
  handleStartConversation: (
    pubkey: string,
    via?: { hubUrl: string; masterPubkey: string; displayName?: string | null },
  ) => Promise<void>;
  /** Names of DM peers who are not members of the hub being viewed. */
  peerNames: Record<string, string>;
  /** The open conversation's box; every conversation keeps its own. */
  inputText: string;
  setInputText: (text: string) => void;
  pendingAttachments: Attachment[];
  setPendingAttachments: (attachments: Attachment[]) => void;
  attachFiles: (files: FileList | null) => Promise<void>;
  handleSendDm: () => Promise<void>;
  /** The 1:1 peer whose DH key changed since it was pinned; sending is
   *  refused until the user accepts the new key. */
  keyChangedPeer: string | null;
  handleAcceptKeyChange: () => Promise<void>;
  onDmEvent: (conversationId: string, msg: DmMessage, hubId: string) => void;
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
  activeHubIdRef,
  selectedConversationForTypingRef,
  getActiveHub,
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
  const [keyChangedPeer, setKeyChangedPeer] = useState<string | null>(null);

  const isKeyChange = (e: unknown) => String(e).includes("dh_key_changed");

  // Asked again on every message that arrives in the open conversation, so a
  // key that changes while it is open shows without a reload.
  async function checkPeerKey(conv: Conversation) {
    const peer = conv.members.find((k) => k !== publicKeyRef.current);
    const hub = getActiveHub();
    if (!peer || !hub) return;
    let changed: string | null = null;
    try {
      await invoke<string | null>("fetch_dh_key", { pubkey: peer, hubUrl: hub.hub_url });
    } catch (e) {
      // A failed lookup is not a change: sending checks again and refuses then.
      if (isKeyChange(e)) changed = peer;
    }
    if (selectedConversationIdRef.current === conv.id) setKeyChangedPeer(changed);
  }

  async function handleAcceptKeyChange() {
    const hub = getActiveHub();
    if (!keyChangedPeer || !hub) return;
    try {
      await invoke("accept_dh_key", { pubkey: keyChangedPeer, hubUrl: hub.hub_url });
      setKeyChangedPeer(null);
    } catch (e) {
      setError(String(e));
    }
  }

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
      const history = await invoke<DmMessageFull[]>("get_dm_messages", { conversationId });
      setDmMessages((prev) => ({
        ...prev,
        [conversationId]: history.map((m) => ({
          id: m.id,
          sender: m.sender,
          sender_name: m.sender_name,
          content: m.content,
          timestamp: m.created_at,
          attachments: m.attachments,
          delivery_failed: m.delivery_failed,
        })),
      }));
    } catch (e) {
      setError(String(e));
    }
  }

  async function selectConversation(conv: Conversation) {
    setSelectedConversation(conv);
    setKeyChangedPeer(null);
    void checkPeerKey(conv);
    clearAllDmTyping();
    setUnreadDms((prev) => {
      if (!prev[conv.id]) return prev;
      const { [conv.id]: _, ...rest } = prev;
      return rest;
    });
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

  async function startDmWith(targetKey: string, targetHubUrl?: string | null) {
    await openDm(targetKey, targetHubUrl ? { [targetKey]: targetHubUrl } : {}, {});
  }

  async function handleStartConversation(
    pubkey: string,
    via?: { hubUrl: string; masterPubkey: string; displayName?: string | null },
  ) {
    if (via?.displayName) rememberPeerName(pubkey, via.displayName);
    await openDm(
      pubkey,
      via ? { [pubkey]: via.hubUrl } : {},
      via ? { [pubkey]: via.masterPubkey } : {},
    );
  }

  async function openDm(targetKey: string, memberHubs: Record<string, string>, memberMasters: Record<string, string>) {
    try {
      const conv = await invoke<Conversation>("create_conversation", {
        members: [targetKey],
        memberHubs,
        memberMasters,
      });
      setConversations((prev) => {
        if (prev.some((c) => c.id === conv.id)) return prev;
        return [...prev, conv];
      });
      await selectConversation(conv);
      setView("dms");
    } catch (e) {
      setError(String(e));
    }
  }

  const { draft, setText, setAttachments, attachFiles, clearDraft } =
    useDmDrafts(selectedConversation?.id ?? null, MAX_ATTACHMENT_BYTES, setError);

  async function handleSendDm() {
    const convId = selectedConversationIdRef.current;
    const conv = convId ? conversationsRef.current.find((c) => c.id === convId) ?? null : null;
    if (!conv) return;

    const { text: content, attachments } = draft;
    if (!content.trim() && attachments.length === 0) return;

    const publicKey = publicKeyRef.current;

    // Throws when nothing was sent, with the draft still in the box. An
    // encrypted send is refused, never downgraded, on a missing or changed key
    // or a failed lookup; the shell does the encrypting and keeps what it
    // sent so history reloads can render it.
    const doSend = async (encrypted: boolean) => {
      await invoke("send_dm", {
        conversationId: conv.id,
        content: encrypted ? undefined : content,
        attachments: attachments.length > 0 ? attachments : undefined,
        plaintext: encrypted ? content : undefined,
      });
      clearDraft(conv.id);
      setDmMessages((prev) => {
        const list = prev[conv.id] || [];
        return {
          ...prev,
          [conv.id]: [
            ...list,
            {
              sender: publicKey || "",
              sender_name: null,
              content,
              timestamp: Math.floor(Date.now() / 1000),
              attachments,
              is_encrypted: encrypted,
            },
          ],
        };
      });
    };

    // Neither a list naming nobody else nor a missing hub is a reason to
    // send in the clear: both used to, without asking (Wavvon-clients#546).
    const notSent = (messageKey: string) =>
      setEncryptionWarning({ messageKey, onCancel: () => setEncryptionWarning(null) });
    // localStorage is device-wide here, so the pin carries the account.
    const pinKey = `wavvon:dm-peer:${publicKey}:${conv.id}`;
    const check = checkDmPeer(conv.members, publicKey ?? "", publicKey ? localStorage.getItem(pinKey) : null);
    if (!publicKey || "refused" in check) {
      notSent(`dm.encryption_warning.${"refused" in check ? check.refused : "failed"}`);
      return;
    }
    localStorage.setItem(pinKey, check.peer);
    const otherKey = check.peer;

    const activeHub = getActiveHub();
    if (!activeHub) { notSent("dm.encryption_warning.failed"); return; }

    try {
      const dhPubkey = await invoke<string | null>("fetch_dh_key", {
        pubkey: otherKey,
        hubUrl: activeHub.hub_url,
      });

      if (!dhPubkey) {
        setEncryptionWarning({
          messageKey: "dm.encryption_warning.no_key",
          onConfirm: async () => {
            setEncryptionWarning(null);
            try {
              await doSend(false);
            } catch (e) {
              setError(String(e));
            }
          },
          onCancel: () => setEncryptionWarning(null),
        });
        return;
      }

      await doSend(true);
    } catch (e) {
      if (isKeyChange(e)) {
        setKeyChangedPeer(otherKey);
        return;
      }
      setEncryptionWarning({
        messageKey: "dm.encryption_warning.failed",
        onCancel: () => setEncryptionWarning(null),
      });
    }
  }

  const onDmEvent = useCallback(
    (conversationId: string, msg: DmMessage, hubId: string) => {
      if (hubId !== activeHubIdRef.current) return;
      const lookingHere =
        viewRef.current === "dms" &&
        selectedConversationIdRef.current === conversationId;
      if (!lookingHere && msg.sender !== publicKeyRef.current) {
        setUnreadDms((prev) => ({ ...prev, [conversationId]: true }));
      }
      // Reload the open conversation instead of appending the frame, as web
      // does: an encrypted DM arrives as a placeholder only.
      if (selectedConversationIdRef.current === conversationId) {
        const open = conversationsRef.current.find((c) => c.id === conversationId);
        if (open) void checkPeerKey(open);
        void loadHistory(conversationId);
      }
    },
    [activeHubIdRef, publicKeyRef]
  );

  const onDmMemberChanged = useCallback(
    (payload: {
      hub_id: string;
      conversation_id: string;
      added: string[];
      removed: string[];
    }) => {
      if (payload.hub_id !== activeHubIdRef.current) return;
      const myKey = publicKeyRef.current;
      if (myKey && payload.removed.includes(myKey)) {
        if (selectedConversationIdRef.current === payload.conversation_id) {
          setSelectedConversation(null);
        }
      }
      void loadConversations();
    },
    [activeHubIdRef, publicKeyRef]
  );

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
    peerNames,
    inputText: draft.text,
    setInputText: setText,
    pendingAttachments: draft.attachments,
    setPendingAttachments: setAttachments,
    attachFiles,
    handleSendDm,
    keyChangedPeer,
    handleAcceptKeyChange,
    onDmEvent,
    onDmMemberChanged,
  };
}
