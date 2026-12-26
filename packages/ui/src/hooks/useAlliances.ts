import { useEffect, useRef, useState } from "react";
import { fileKey, isAllianceOwnerUnreachable, isAllianceReadNotGranted, newId, sendIds } from "@wavvon/core";
import { useOlderPages } from "./useOlderPages";
import type { AllianceInfo, AllianceSharedChannel, Message } from "../types";
import { sendToAllianceChannel, errorText } from "../utils/allianceSend";
import { mergeMissedMessages } from "../utils/mergeMissedMessages";
import type { StickerToSend } from "../components/stickers/chatStickerActions";

// The alliance axis of a hub: which alliances this hub is in, which channels
// each one shares, and — for a channel hosted on the *other* hub — reading and
// posting to it through our own hub (alliances.md).
//
// Converged from the two app copies 2026-09-07. They had split the work
// differently rather than diverged in behaviour: web kept selection and
// messages here, desktop kept them inline in useChannelMessages. Web's split
// won because the alliance IO belongs with the alliance state, and it leaves
// useChannelMessages taking the same props on both clients.
//
// One thing did NOT travel: desktop's selectAllianceChannel opened a shared
// channel as a *local* channel when its id matched one of our own. That branch
// cannot be reached — ChannelSidebar builds the alliance list as `remoteOnly`,
// filtering out exactly the channels it would have caught — so it went with
// the merge rather than into it.

export interface SelectedAllianceChannel {
  alliance_id: string;
  alliance_name: string;
  channel: AllianceSharedChannel;
}

/** The box of a shared channel, as `sendIds` knows it. */
export const alliancePlace = (allianceId: string, channelId: string) => `alliance/${allianceId}/${channelId}`;

export interface AllianceDeps {
  listAlliances: () => Promise<AllianceInfo[]>;
  listSharedChannels: (allianceId: string) => Promise<AllianceSharedChannel[]>;
  /** Oldest first. `before` is the id of the oldest message held, for
   *  scrollback; absent for the newest page. */
  getChannelMessages: (allianceId: string, channelId: string, before?: string) => Promise<Message[]>;
  sendChannelMessage: (id: string, allianceId: string, channelId: string, content: string, attachmentIds?: string[], stickerId?: string) => Promise<void>;
  /** Has the hub that owns the channel hold a sticker, and answers its id
   *  there. Absent where the hub cannot (`alliance.stickers`). */
  ensureChannelSticker?: (allianceId: string, channelId: string, sticker: StickerToSend) => Promise<{ id: string }>;
  /** A file for the channel, held by the hub that owns it until a message
   *  claims it. Absent where the hub cannot take one (`alliance.attachments`). */
  uploadChannelFile?: (allianceId: string, channelId: string, file: File, asFile: boolean) => Promise<{ id: string }>;
  /** Shown to the user. Both clients pass their own error surface. */
  onError: (message: string) => void;
}

export interface AlliancesReturn {
  userAlliances: AllianceInfo[];
  setUserAlliances: React.Dispatch<React.SetStateAction<AllianceInfo[]>>;
  allianceChannels: Record<string, AllianceSharedChannel[]>;
  setAllianceChannels: React.Dispatch<React.SetStateAction<Record<string, AllianceSharedChannel[]>>>;
  selectedAllianceChannel: SelectedAllianceChannel | null;
  setSelectedAllianceChannel: React.Dispatch<React.SetStateAction<SelectedAllianceChannel | null>>;
  allianceMessages: Message[];
  setAllianceMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  /** The owning hub refused to let this hub's visitors read the selected
   *  channel (`alliance_read_not_granted`): a closed channel, not an error. */
  allianceReadRefused: boolean;
  loadAlliances: () => Promise<void>;
  selectAllianceChannel: (alliance: AllianceInfo, channel: AllianceSharedChannel) => Promise<void>;
  clearSelectedAllianceChannel: () => void;
  /** True if the hub took the message. Callers own the composer, and a false
   *  here is what keeps a failed send's text in it — desktop did that and web
   *  cleared the box first, losing the message on any error. */
  sendAllianceMessage: (content: string, files?: { file: File; asFile: boolean }[]) => Promise<boolean>;
  /** A recorded voice message, a message of its own. Throws, so the recorder can say why. */
  sendAllianceVoice: (file: File) => Promise<void>;
  /** A sticker, a message of its own. Throws, so the picker can say why. */
  sendAllianceSticker: (sticker: StickerToSend) => Promise<void>;
  /** The message list's element and scroll handler, so nearing its top loads
   *  the page before. */
  allianceScrollback: AllianceScrollback;
}

export interface AllianceScrollback {
  ref: React.RefObject<HTMLDivElement | null>;
  onScroll: () => void;
}

const ALLIANCE_POLL_MS = 8000;
const ALLIANCE_RECHECK_MS = 10000;

export function useAlliances(deps: AllianceDeps): AlliancesReturn {
  const [userAlliances, setUserAlliances] = useState<AllianceInfo[]>([]);
  const [allianceChannels, setAllianceChannels] = useState<Record<string, AllianceSharedChannel[]>>({});
  const [selectedAllianceChannel, setSelectedAllianceChannel] = useState<SelectedAllianceChannel | null>(null);
  const [allianceMessages, setAllianceMessages] = useState<Message[]>([]);
  const [allianceReadRefused, setAllianceReadRefused] = useState(false);
  const allianceListRef = useRef<HTMLDivElement | null>(null);
  const { loadOlder } = useOlderPages({
    containerRef: allianceListRef,
    items: allianceMessages,
    setItems: setAllianceMessages,
    fetchOlder: (beforeId) =>
      deps.getChannelMessages(
        selectedAllianceChannel!.alliance_id,
        selectedAllianceChannel!.channel.channel_id,
        beforeId,
      ),
    resetKey: selectedAllianceChannel
      ? `${selectedAllianceChannel.alliance_id}/${selectedAllianceChannel.channel.channel_id}`
      : null,
  });

  // Only the latest load may write: one still running for the hub just left
  // would put its alliances under the new one.
  const loadSeqRef = useRef(0);

  async function loadAlliances() {
    const seq = ++loadSeqRef.current;
    let list: AllianceInfo[];
    try {
      list = await deps.listAlliances();
    } catch (e) {
      if (seq !== loadSeqRef.current) return;
      // Empty is the right thing to render — an alliance we cannot list is
      // one we cannot use — but it is also what "this hub has no alliances"
      // looks like, so the reason has to go somewhere. Not onError: this runs
      // on every hub load, and a hub predating alliances answers 404.
      console.warn("[alliances] could not list alliances:", e);
      setUserAlliances([]);
      setAllianceChannels({});
      return;
    }

    if (seq !== loadSeqRef.current) return;
    setUserAlliances(list);
    const byId: Record<string, AllianceSharedChannel[]> = {};
    await Promise.all(
      list.map(async (a) => {
        try {
          byId[a.id] = await deps.listSharedChannels(a.id);
        } catch (e) {
          console.warn(`[alliances] could not list shared channels of ${a.id}:`, e);
          byId[a.id] = [];
        }
      }),
    );
    if (seq === loadSeqRef.current) setAllianceChannels(byId);
  }

  // A channel whose owning hub stopped answering is kept, marked, so it shows
  // disabled with the reason rather than failing quietly (Wavvon-clients#1095).
  // The mark goes as soon as the owner answers again.
  function setReachability(allianceId: string, channelId: string, unreachable: boolean) {
    setAllianceChannels((prev) => {
      const list = prev[allianceId];
      if (!list?.some((c) => c.channel_id === channelId && !!c.unreachable !== unreachable)) return prev;
      return { ...prev, [allianceId]: list.map((c) => (c.channel_id === channelId ? { ...c, unreachable } : c)) };
    });
    setSelectedAllianceChannel((sel) =>
      sel && sel.alliance_id === allianceId && sel.channel.channel_id === channelId && !!sel.channel.unreachable !== unreachable
        ? { ...sel, channel: { ...sel.channel, unreachable } }
        : sel,
    );
  }

  function markUnreachable(allianceId: string, channelId: string) {
    setReachability(allianceId, channelId, true);
  }

  // While any channel is marked, its alliance's list is asked again now and
  // then: the member's hub asks each owner live, so the list says when one is
  // back, for channels that cannot be opened to find out.
  const markedAlliances = Object.entries(allianceChannels)
    .filter(([, list]) => list.some((c) => c.unreachable))
    .map(([id]) => id)
    .sort()
    .join(",");
  useEffect(() => {
    if (!markedAlliances) return;
    const ids = markedAlliances.split(",");
    const timer = setInterval(() => {
      if (document.hidden) return;
      for (const id of ids) {
        deps.listSharedChannels(id)
          .then((list) => {
            for (const c of list) setReachability(id, c.channel_id, !!c.unreachable);
          })
          .catch(() => {});
      }
    }, ALLIANCE_RECHECK_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markedAlliances]);

  /** Runs a call against the open channel, marking it on an unreachable owner. */
  async function onChannel<T>(allianceId: string, channelId: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (isAllianceOwnerUnreachable(e)) markUnreachable(allianceId, channelId);
      throw e;
    }
  }

  // Bumped by every change of the open channel: an answer that arrives after
  // the next change is another channel's.
  const openSeqRef = useRef(0);

  function clearSelectedAllianceChannel() {
    openSeqRef.current++;
    setSelectedAllianceChannel(null);
    setAllianceMessages([]);
    setAllianceReadRefused(false);
  }

  async function selectAllianceChannel(alliance: AllianceInfo, channel: AllianceSharedChannel) {
    const seq = ++openSeqRef.current;
    setSelectedAllianceChannel({
      alliance_id: alliance.id,
      alliance_name: alliance.name,
      channel,
    });
    setAllianceMessages([]);
    setAllianceReadRefused(false);
    try {
      const messages = await deps.getChannelMessages(alliance.id, channel.channel_id);
      if (seq === openSeqRef.current) setAllianceMessages(messages);
    } catch (e) {
      if (seq !== openSeqRef.current) return;
      if (isAllianceReadNotGranted(e)) setAllianceReadRefused(true);
      else if (isAllianceOwnerUnreachable(e)) markUnreachable(alliance.id, channel.channel_id);
      else deps.onError(errorText(e));
    }
  }

  // The other hub has no socket to this client, so the open channel is asked
  // again now and then.
  const openKey = selectedAllianceChannel ? `${selectedAllianceChannel.alliance_id}/${selectedAllianceChannel.channel.channel_id}` : null;
  useEffect(() => {
    if (!openKey || allianceReadRefused) return;
    const [allianceId, channelId] = openKey.split("/");
    const seq = openSeqRef.current;
    const timer = setInterval(() => {
      if (document.hidden) return;
      deps.getChannelMessages(allianceId, channelId)
        .then((fresh) => {
          setReachability(allianceId, channelId, false);
          if (seq === openSeqRef.current) setAllianceMessages((prev) => mergeMissedMessages(prev, fresh));
        })
        .catch((e) => { if (isAllianceOwnerUnreachable(e)) markUnreachable(allianceId, channelId); });
    }, ALLIANCE_POLL_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey, allianceReadRefused]);

  async function sendAllianceMessage(content: string, files: { file: File; asFile: boolean }[] = []): Promise<boolean> {
    if (!selectedAllianceChannel) return false;
    const { alliance_id, channel } = selectedAllianceChannel;
    const seq = openSeqRef.current;
    const upload = deps.uploadChannelFile;
    const { ok, messages } = await sendToAllianceChannel(
      {
        send: (text) => onChannel(alliance_id, channel.channel_id, () => sendIds.send(alliancePlace(alliance_id, channel.channel_id), [text, files.map((f) => fileKey(f.file))], async (id) => {
          const ids = files.length && upload
            ? (await Promise.all(files.map((f) => upload(alliance_id, channel.channel_id, f.file, f.asFile)))).map((a) => a.id)
            : undefined;
          await deps.sendChannelMessage(id, alliance_id, channel.channel_id, text, ids);
        }, true)),
        refresh: () => deps.getChannelMessages(alliance_id, channel.channel_id),
        onError: deps.onError,
      },
      content,
      files.length > 0 && !!upload,
    );
    if (messages && seq === openSeqRef.current) setAllianceMessages(messages);
    return ok;
  }

  async function sendAllianceSticker(sticker: StickerToSend): Promise<void> {
    if (!selectedAllianceChannel || !deps.ensureChannelSticker) return;
    const { alliance_id, channel } = selectedAllianceChannel;
    const seq = openSeqRef.current;
    const place = `sticker/${alliancePlace(alliance_id, channel.channel_id)}`;
    // Failed, and yet it is there: picking it again is another one.
    if (allianceMessages.some((m) => m.id === sendIds.failedId(place))) sendIds.forget(place);
    await onChannel(alliance_id, channel.channel_id, () => sendIds.send(place, sticker, async (id) => {
      const held = await deps.ensureChannelSticker!(alliance_id, channel.channel_id, sticker);
      await deps.sendChannelMessage(id, alliance_id, channel.channel_id, "", undefined, held.id);
    }));
    const fresh = await deps.getChannelMessages(alliance_id, channel.channel_id).catch(() => null);
    if (fresh && seq === openSeqRef.current) setAllianceMessages(fresh);
  }

  async function sendAllianceVoice(file: File): Promise<void> {
    if (!selectedAllianceChannel || !deps.uploadChannelFile) return;
    const { alliance_id, channel } = selectedAllianceChannel;
    const seq = openSeqRef.current;
    await onChannel(alliance_id, channel.channel_id, async () => {
      const held = await deps.uploadChannelFile!(alliance_id, channel.channel_id, file, true);
      await deps.sendChannelMessage(newId(), alliance_id, channel.channel_id, "", [held.id]);
    });
    const fresh = await deps.getChannelMessages(alliance_id, channel.channel_id).catch(() => null);
    if (fresh && seq === openSeqRef.current) setAllianceMessages(fresh);
  }

  return {
    userAlliances,
    setUserAlliances,
    allianceChannels,
    setAllianceChannels,
    selectedAllianceChannel,
    setSelectedAllianceChannel,
    allianceMessages,
    setAllianceMessages,
    allianceReadRefused,
    loadAlliances,
    selectAllianceChannel,
    clearSelectedAllianceChannel,
    sendAllianceMessage,
    sendAllianceVoice,
    sendAllianceSticker,
    allianceScrollback: { ref: allianceListRef, onScroll: loadOlder },
  };
}

