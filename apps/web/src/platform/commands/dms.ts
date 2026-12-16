import {
  DhKeyChangedError,
  Dms,
  DmError,
  RecipientHasNoKeyError,
  type DmMessage as SdkDmMessage,
} from "@wavvon/sdk";
import i18n from "@wavvon/i18n";
import { dmClient, dmFetch, dmSession } from "../dmHub";
import { fetchAllPages, LIST_CURSOR_CAP, LIST_MAX_PAGES, LIST_PAGE_SIZE } from "./paged";
import { dmStore } from "../dmStore";
import { asHubApiError } from "../http";
import { loadIdentity } from "../../identity/store";
import { forgetDhKey, resolveDmSendAttribution } from "./dhKeys";
import type { Conversation, DmMessageFull, Attachment } from "@shared/types";

export { DhKeyChangedError };

async function dms(): Promise<{ dms: Dms; me: string; hubUrl: string }> {
  const identity = await loadIdentity();
  if (!identity) throw new Error("No identity");
  const { senderPubkey } = resolveDmSendAttribution(identity);
  const session = await dmSession();
  const client = await dmClient();
  return { dms: new Dms(client, { store: dmStore(), canonicalPubkey: senderPubkey }), me: senderPubkey, hubUrl: session.hub_url };
}

async function onDmHub<T>(run: (d: Dms, me: string) => Promise<T>): Promise<T> {
  const { dms: d, me, hubUrl } = await dms();
  try {
    return await asHubApiError(hubUrl, () => run(d, me));
  } catch (e) {
    throw presentable(e);
  }
}

/** The refusals the user reads, in words. */
function presentable(e: unknown): unknown {
  if (e instanceof DmError) {
    if (e.kind === "not_direct") return new Error(i18n.t("dm.not_direct"));
    if (e.kind === "no_peer") return new Error(i18n.t("dm.encryption_warning.no_peer"));
    if (e.kind === "peer_changed") return new Error(i18n.t("dm.encryption_warning.peer_changed"));
  }
  return e;
}

/** Which message to show for an encrypted DM this device could not read.
 *
 *  A message *we* sent is not a failure: a ratchet cannot decrypt its own
 *  envelopes, so the only readable copy is the one the sending device stashed
 *  locally. Without one it was sent from another device, or this one's storage
 *  was cleared; neither is breakage. Someone else's message that will not open
 *  *is* a failure and says so, as does one whose signature did not verify. */
export function unreadableDmKey(error: Error | null): string {
  return error instanceof DmError && error.kind === "own_message"
    ? "dm.own_message_other_device"
    : "dm.decryption_failed";
}

// Not Dms.conversations(): that asks the hub for /info first, and this runs on
// the boot path that picks the first channel. The session already holds the
// capabilities it would ask for, so the extra round trip is only latency.
export async function listConversations(): Promise<Conversation[]> {
  const caps = (await dmSession()).capabilities ?? null;
  const all = await fetchAllPages<Conversation>({
    capabilities: caps,
    capability: LIST_CURSOR_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (c) => c.id,
    fetchPage: async (params) =>
      (await (await dmFetch(params ? `/conversations?${params}` : "/conversations")).json()) as Conversation[],
    label: "listConversations",
  });
  return all.filter((c) => c.conv_type === "dm" && c.members.length === 2);
}

/** `via` is for a person found through an alliance: they are a stranger to our
 *  hub, so it needs their hub's URL to deliver to and their master key to look
 *  their home hubs up by. */
export async function createConversation(
  member: string,
  via?: { hubUrl: string; masterPubkey?: string },
): Promise<Conversation> {
  return (await onDmHub((d) => d.createConversation(member, via))) as unknown as Conversation;
}

/** One conversation as the DM hub has it. Exported because the WS arm that
 *  reacts to membership changes needs the same hub the list came from. */
export async function getConversation(conversation_id: string): Promise<Conversation> {
  return (await onDmHub((d) => d.conversation(conversation_id))) as unknown as Conversation;
}

// A ratchet key is single-use: the first read of a received message spends it.
// The plaintext is kept per message id so the message reads again after a
// reload; the SDK itself only remembers it in memory.
let reading: Promise<unknown> = Promise.resolve();

function rxKey(id: string): string {
  return `rx/${id}`;
}

async function present(m: SdkDmMessage, me: string): Promise<DmMessageFull> {
  const store = dmStore();
  let plain = m.content;
  const received = m.encrypted && m.sender !== me;
  if (received) {
    if (plain) {
      if ((await store.get(rxKey(m.id))) === undefined) {
        await store.set(rxKey(m.id), JSON.stringify({ content: plain.content, attachments: plain.attachments }));
      }
    } else {
      const kept = await store.get(rxKey(m.id));
      if (kept !== undefined) plain = JSON.parse(kept) as NonNullable<SdkDmMessage["content"]>;
    }
  }
  return {
    id: m.id,
    conversation_id: m.conversationId,
    sender: m.sender,
    sender_name: m.senderName,
    content: plain ? plain.content : i18n.t(unreadableDmKey(m.error)),
    created_at: m.createdAt,
    attachments: plain?.attachments,
    is_encrypted: m.encrypted,
    delivery_failed: m.deliveryFailed,
  };
}

export async function getDmMessages(
  conversation_id: string,
  before?: string,
  limit = 50,
): Promise<DmMessageFull[]> {
  const run = reading.then(() =>
    onDmHub(async (d, me) => {
      const msgs = await d.messages(conversation_id, { limit, cursor: before });
      return Promise.all(msgs.map((m) => present(m, me)));
    }),
  );
  reading = run.catch(() => {});
  return run;
}

export interface SendDmOptions {
  /** Asked before a message would leave unencrypted, and only then. Returning
   *  false abandons the send with the composer untouched.
   *
   *  Required in practice: without it this refuses rather than guessing, which
   *  is the one direction that cannot leak. */
  confirmUnencrypted?: () => Promise<boolean>;
}

export type SendDmResult = "sent" | "cancelled";

export async function sendDm(
  conversation_id: string,
  content: string,
  attachments?: Attachment[],
  opts?: SendDmOptions,
): Promise<SendDmResult> {
  return onDmHub(async (d) => {
    try {
      await d.send(conversation_id, { content, attachments });
      return "sent";
    } catch (e) {
      // A real absence of a key, and the user's call to make: the message would
      // reach their hub readable. A lookup that merely failed is another error
      // and is never offered the clear path.
      if (!(e instanceof RecipientHasNoKeyError)) throw e;
    }
    if (!opts?.confirmUnencrypted || !(await opts.confirmUnencrypted())) return "cancelled";
    await d.sendPlaintext(conversation_id, content, attachments);
    return "sent";
  });
}

/** The user checked with the peer and accepts the key the hub now holds. */
export async function acceptDhKey(pubkey: string): Promise<void> {
  await onDmHub((d) => d.acceptDhKey(pubkey).catch((e) => {
    if (!(e instanceof RecipientHasNoKeyError)) throw e;
  }));
  forgetDhKey(pubkey);
}

/** The 1:1 peer whose key changed since we pinned it, for the warning shown
 *  on opening a conversation; null otherwise. A failed lookup is not a
 *  change: sending checks again and refuses then. */
export async function dmPeerKeyChanged(conversation: Pick<Conversation, "conv_type" | "members" | "id">): Promise<string | null> {
  try {
    return await onDmHub((d) => d.peerKeyChanged(conversation as never));
  } catch {
    return null;
  }
}

