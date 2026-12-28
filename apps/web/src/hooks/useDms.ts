import { useEffect, useMemo, useRef, useState } from "react";
import { getDmMessages, sendDm, createConversation, getConversation, listConversations, HubApiError, NoHomeHubError, acceptDeviceKey, acceptIdentityHead, dmSecurityState, onDmNotice } from "@platform";
import { readDmsAgain, sendDmMessage } from "../platform/commands/dms";
import i18n from "@wavvon/i18n";
import { formatPubkey, sendIds } from "@wavvon/core";
import { answerGuardianInvite, checkGuardianAnswers, guardianAnswers as readGuardianAnswers, onGuardianInvitesChanged } from "../platform/guardianInvites";
import { dmPeerNames, identityErrorText, readFileAsB64, useDmDrafts, useDmReadMarks, useSending, useUnopenedDms, type DmItemMessage, type DmSecurityState, type EncryptionWarning } from "@wavvon/ui";
import { onIdentityStatus } from "../platform/identityStatus";
import { accountKey } from "../utils/accountScope";
import { getActiveAccountId } from "../identity/store";
import { loadDmPeerNames, rememberDmPeerName } from "../utils/dmPeerNames";
import type { Conversation, DmMessage } from "@shared/types";

// The hub's default inline cap. A DM's files travel base64 inside the
// message, so the hub has the final say; this only stops the client from
// reading something it will refuse anyway.
const DM_ATTACHMENTS_CAP_B64 = 3 * 1024 * 1024;

interface UseDmsParams {
  view: "channels" | "dms";
  setUnreadDms: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  /** App-side navigation on entering a conversation (deselect channel, switch view). */
  onConversationSelected: () => void;
  showHubError: (msg: string) => void;
}

function toDmMessages(msgs: Awaited<ReturnType<typeof getDmMessages>>): DmMessage[] {
  return msgs.map((m) => ({
    id: m.id,
    sender: m.sender,
    sender_name: m.sender_name,
    content: m.content,
    timestamp: m.created_at,
    attachments: m.attachments,
    is_encrypted: m.is_encrypted,
    delivery_failed: m.delivery_failed,
    unopened: m.unopened,
    guardian: m.guardian,
    poll: m.poll,
    event: m.event,
    sticker: m.sticker,
  }));
}

// Conversations, per-conversation message log, and the DM WS arms.
// Encryption is transparent here — getDmMessages/sendDm handle it in the
// platform command layer.
export function useDms({
  view,
  setUnreadDms,
  onConversationSelected,
  showHubError,
}: UseDmsParams) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [peerNames, setPeerNames] = useState<Record<string, string>>(loadDmPeerNames);
  const [dmMessages, setDmMessages] = useState<Record<string, DmMessage[]>>({});
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const { draft, setText, setAttachments, attachFiles, clearDraft } =
    useDmDrafts(selectedConversation?.id ?? null, DM_ATTACHMENTS_CAP_B64, showHubError);
  const [encryptionWarning, setEncryptionWarning] = useState<EncryptionWarning | null>(null);
  // What the open conversation shows about devices: an identity conflict
  // (blocks it whole), devices left out because their key changed (only
  // those), and the device notices (multi-device-dms.md §7).
  const [dmSecurity, setDmSecurity] = useState<DmSecurityState | null>(null);
  const [guardianAnswers, setGuardianAnswers] = useState(readGuardianAnswers);
  useEffect(() => onGuardianInvitesChanged(() => setGuardianAnswers(readGuardianAnswers())), []);
  // An answer that came while this device was closed.
  useEffect(() => { void checkGuardianAnswers().catch(() => {}); }, []);
  const selectedConvRef = useRef<Conversation | null>(null);
  // The socket's handlers are made once: they reach the list and names here.
  const shownRef = useRef<{ conversations: Conversation[]; names: Record<string, string> }>({ conversations: [], names: {} });
  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; }, [view]);
  useEffect(() => {
    selectedConvRef.current = selectedConversation;
  }, [selectedConversation]);

  const lookingAt = (convId: string) => viewRef.current === "dms" && selectedConvRef.current?.id === convId;
  const { sending, run: runSend } = useSending();
  const checkUnopened = useUnopenedDms({
    storageKey: accountKey("wavvon.dmUnopenedTold"),
    me: getActiveAccountId(),
    readAgain: readDmsAgain,
    tell: async (convId, ids) => { await sendDmMessage(convId, { content: i18n.t("dm.items.unopened_content"), unreadable: ids }); },
  });
  const { received, undelivered, markRead, askAgain } = useDmReadMarks({
    storageKey: accountKey("wavvon.dmReadUpTo"),
    me: getActiveAccountId(),
    conversations,
    newestMessages: async (convId) => {
      const msgs = await getDmMessages(convId, undefined, 20);
      void checkUnopened(convId, msgs);
      return msgs;
    },
    isLooking: lookingAt,
    setUnreadDms,
  });

  // The home hubs are where the conversations are: read again when they change.
  const homeHubsRef = useRef("");
  useEffect(() => onIdentityStatus((s) => {
    const hubs = (s?.homeHubs ?? []).join(" ");
    if (hubs === homeHubsRef.current) return;
    homeHubsRef.current = hubs;
    if (hubs) listConversations().then(setConversations).catch(() => {});
  }), []);

  /** Shows the log just read; what is on screen is read. */
  function showLog(convId: string, msgs: Awaited<ReturnType<typeof getDmMessages>>) {
    setDmMessages((prev) => ({ ...prev, [convId]: toDmMessages(msgs) }));
    if (lookingAt(convId)) markRead(convId, msgs);
    void checkUnopened(convId, msgs).then((again) => { if (again) showLog(convId, again); });
  }

  // Asked again on every message and device notice, so a change while the
  // conversation is open shows without a reload.
  async function checkSecurity(conv: Conversation) {
    try {
      const state = await dmSecurityState(conv);
      if (selectedConvRef.current?.id === conv.id) setDmSecurity(state);
    } catch {
      // no home hub, or offline: sending checks again and says why
    }
  }

  useEffect(() => onDmNotice(() => {
    const conv = selectedConvRef.current;
    if (conv) void checkSecurity(conv);
  }), []);

  async function accept(run: () => Promise<void>) {
    try {
      await run();
      const conv = selectedConvRef.current;
      if (conv) await checkSecurity(conv);
    } catch (e) {
      showHubError(e instanceof HubApiError ? e.message : String(e));
    }
  }

  const handleAcceptIdentity = (identityId: string) => accept(() => acceptIdentityHead(identityId));
  const handleAcceptDevice = (identityId: string, deviceId: string) => accept(() => acceptDeviceKey(identityId, deviceId));

  /** Errors reach the card, which shows them; the log reloads to show the answer sent. */
  async function handleGuardianAnswer(inviterId: string, accept: boolean, invitedAt: number) {
    const conv = selectedConvRef.current;
    if (!conv) return;
    await answerGuardianInvite(conv.id, inviterId, accept, invitedAt);
    getDmMessages(conv.id).then((msgs) => showLog(conv.id, msgs)).catch(() => {});
  }

  async function handleSelectConversation(conv: Conversation) {
    setSelectedConversation(conv);
    selectedConvRef.current = conv;
    setDmSecurity(null);
    void checkSecurity(conv);
    onConversationSelected();
    markRead(conv.id);
    // Read again every time: what arrived while the conversation was closed is
    // only marked unread. What was loaded before shows meanwhile.
    try {
      showLog(conv.id, await getDmMessages(conv.id));
    } catch {}
  }

  // The hub dedupes 1:1 DMs server-side (create_conversation returns the
  // existing conversation instead of a duplicate), so this is safe to call
  // even if a conversation with this member already exists locally.
  async function handleStartConversation(
    pubkey: string,
    via?: { hubUrl: string; identityId?: string; displayName?: string | null },
  ) {
    try {
      const conv = await createConversation(pubkey, via);
      if (via?.displayName) setPeerNames(rememberDmPeerName(pubkey, via.displayName));
      setConversations((prev) => prev.some((c) => c.id === conv.id)
        ? prev.map((c) => c.id === conv.id ? conv : c)
        : [conv, ...prev]);
      await handleSelectConversation(conv);
    } catch (e) {
      showHubError(identityErrorText(e));
      // Direct messages say why there are none and offer the choice.
      if (e instanceof NoHomeHubError) onConversationSelected();
    }
  }

  // Resolved by whichever button the user presses in EncryptionWarningModal.
  // A pending ask is the only reason this hook holds a promise: sendDm needs
  // an answer, and the answer arrives from the render tree.
  function confirmUnencrypted(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      setEncryptionWarning({
        onConfirm: () => { setEncryptionWarning(null); resolve(true); },
        onCancel: () => { setEncryptionWarning(null); resolve(false); },
      });
    });
  }

  /** A poll, vote, event or answer (wire-format.md, "DM plaintext"):
   *  encrypted or not at all, then the log reloads as after any send. */
  async function handleSendItem(convId: string, item: DmItemMessage) {
    await sendDmMessage(convId, item, "dm.items.no_devices");
    // Sent already: a failed reload only delays showing it.
    const msgs = await getDmMessages(convId).catch(() => null);
    if (msgs) showLog(convId, msgs);
  }

  async function handleSendDm() {
    if (!selectedConversation || (!draft.text.trim() && draft.attachments.length === 0)) return;
    await runSend(() => sendNow(draft.text.trim(), draft.attachments.length > 0 ? draft.attachments : undefined, true));
  }

  /** A recorded voice message: a message of its own, whatever is in the box stays there. */
  async function handleSendVoice(file: File) {
    if (!selectedConversation) return;
    const data_b64 = await readFileAsB64(file);
    await runSend(() => sendNow("", [{ name: file.name, mime: file.type || "audio/webm", data_b64 }], false));
  }

  async function sendNow(text: string, attachments: { name: string; mime: string; data_b64: string }[] | undefined, fromBox: boolean) {
    if (!selectedConversation) return;
    const convId = selectedConversation.id;
    try {
      // Clearing the composer is now the last step, not the first: a send
      // that is refused — or declined at the encryption prompt — leaves what
      // was typed where the user left it.
      const { members } = selectedConversation;
      const sent = await sendIds.send(`dm/${convId}`, [text, attachments], (id) => sendDm(id, convId, text, attachments, { confirmUnencrypted, members }));
      if (sent === "cancelled") return;
    } catch (e) {
      void checkSecurity(selectedConversation);
      showHubError(e instanceof HubApiError ? e.message : String(e));
      return;
    }
    if (fromBox) clearDraft(convId);
    // The hub sends a DM to the sender's other connections, not to this one, so
    // reload the log to show it — same source-of-truth reload the
    // onDm arm does for inbound messages. Send already succeeded: a reload
    // failure here must not put the text back (that invites a double-send).
    try {
      showLog(convId, await getDmMessages(convId));
    } catch {}
  }

  // What came while a hub's socket was down never comes over it.
  const droppedHubs = useRef(new Set<string>());
  function onDmHubStatus(hubId: string, connected: boolean) {
    if (!connected) droppedHubs.current.add(hubId);
    else if (droppedHubs.current.delete(hubId)) {
      askAgain();
      listConversations().then(setConversations).catch(() => {});
      const open = selectedConvRef.current;
      if (open) getDmMessages(open.id).then((msgs) => showLog(open.id, msgs)).catch(() => {});
    }
  }

  // WS arms — plugged into App's handler registry.
  function onDm(raw: unknown) {
    const m = raw as Record<string, unknown>;
    const convId = m.conversation_id as string | undefined;
    if (!convId) return;
    const at = typeof m.timestamp === "number" ? m.timestamp : Infinity;
    // Sent from another device of ours: it may answer what is unread here.
    if (m.sender === getActiveAccountId()) askAgain(convId);
    else received(convId, at, m.message_id as string | undefined);
    // The home hub may have learned the sender's new name with this message.
    getConversation(convId).then(putConversation).catch(() => {});
    // A friend's answer to a guardian invitation arrives as a DM like any other.
    void checkGuardianAnswers(convId).catch(() => {});
    // WS gives plaintext (or "[encrypted]" placeholder for encrypted).
    // Reload conversation messages so the browser client can auto-decrypt.
    if (convId === selectedConvRef.current?.id) {
      void checkSecurity(selectedConvRef.current);
      getDmMessages(convId).then((msgs) => showLog(convId, msgs)).catch(() => {});
    }
  }

  function putConversation(updated: Conversation) {
    // A group an older hub still holds is not shown (direct messages are
    // 1:1 only).
    if (updated.conv_type !== "dm" || updated.members.length !== 2) return;
    // Upsert: a brand-new conversation (someone just started a DM with us)
    // arrives here too, so prepend it when it's not in the list yet.
    setConversations((prev) => prev.some((c) => c.id === updated.id)
      ? prev.map((c) => c.id === updated.id ? updated : c)
      : [updated, ...prev]);
  }

  /** No home hub of the other person took a message of ours. */
  function onDmDeliveryFailed(raw: unknown) {
    const { conversation_id: convId } = raw as { conversation_id: string };
    const { conversations: known, names } = shownRef.current;
    const peer = known.find((c) => c.id === convId)?.members.find((m) => m !== getActiveAccountId());
    showHubError(i18n.t("dm.not_delivered", { name: peer ? names[peer] ?? formatPubkey(peer) : i18n.t("notify.someone") }));
    undelivered(convId);
    if (convId === selectedConvRef.current?.id) getDmMessages(convId).then((msgs) => showLog(convId, msgs)).catch(() => {});
  }

  function onDmMemberChanged(raw: unknown) {
    const m = raw as { conversation_id?: string; added?: string[]; removed?: string[] };
    if (!m.conversation_id) return;
    const convId = m.conversation_id;
    getConversation(convId).then(putConversation).catch(() => {
      // Fetch fails when we were the one removed — drop the conversation.
      setConversations((prev) => prev.filter((c) => c.id !== convId));
    });
  }

  const allPeerNames = useMemo(() => dmPeerNames(conversations, peerNames), [conversations, peerNames]);
  useEffect(() => { shownRef.current = { conversations, names: allPeerNames }; }, [conversations, allPeerNames]);

  return {
    conversations,
    setConversations,
    dmMessages,
    selectedConversation,
    setSelectedConversation,
    selectedConvRef,
    encryptionWarning,
    handleSelectConversation,
    dmSecurity,
    handleAcceptIdentity,
    handleAcceptDevice,
    guardianAnswers,
    handleGuardianAnswer,
    handleSendItem,
    handleSendVoice,
    handleStartConversation,
    peerNames: allPeerNames,
    handleSendDm,
    inputText: draft.text,
    setInputText: (text: string) => {
      if (!text && selectedConversation) sendIds.forget(`dm/${selectedConversation.id}`);
      setText(text);
    },
    pendingAttachments: draft.attachments,
    setPendingAttachments: setAttachments,
    attachFiles,
    onDm,
    onDmMemberChanged,
    onDmDeliveryFailed,
    sending,
    onDmHubStatus,
  };
}
