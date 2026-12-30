import { useEffect, useRef, useState } from "react";

let nextOrder = 0;

export interface PendingFile {
  /** When it was picked, so files that come back keep their place. */
  order: number;
  file: File;
  objectUrl: string;
  asFile: boolean;
}

export interface PendingFilesState {
  files: PendingFile[];
  add: (list: ArrayLike<File> | null) => void;
  remove: (index: number) => void;
  toggleAsFile: (index: number) => void;
  /** Take the files out of the box to send them, so a second Enter while they
   *  upload cannot send them again. `putBack` when the send fails. */
  take: () => TakenFiles;
}

export interface TakenFiles {
  files: PendingFile[];
  sent: () => void;
  putBack: () => void;
}

const NONE: PendingFile[] = [];

/** The files waiting in a channel's box. Each channel keeps its own, so one
 *  picked in a channel is never sent to another. What this returns acts on the
 *  channel it was rendered for, also when a send ends after the reader left. */
export function usePendingFiles(channelId: string | null): PendingFilesState {
  const [byChannel, setByChannel] = useState<Record<string, PendingFile[]>>({});
  const live = useRef(byChannel);
  live.current = byChannel;

  useEffect(
    () => () => Object.values(live.current).flat().forEach((f) => URL.revokeObjectURL(f.objectUrl)),
    [],
  );

  const files = (channelId && byChannel[channelId]) || NONE;

  function update(change: (held: PendingFile[]) => PendingFile[]) {
    if (!channelId) return;
    setByChannel((prev) => ({ ...prev, [channelId]: change(prev[channelId] ?? NONE) }));
  }

  return {
    files,
    add: (list) => {
      if (!channelId || !list || list.length === 0) return;
      const added = Array.from(list).map((file) => ({ order: nextOrder++, file, objectUrl: URL.createObjectURL(file), asFile: false }));
      update((held) => [...held, ...added]);
    },
    remove: (index) => {
      if (files[index]) URL.revokeObjectURL(files[index].objectUrl);
      update((held) => held.filter((_, i) => i !== index));
    },
    toggleAsFile: (index) => update((held) => held.map((f, i) => (i === index ? { ...f, asFile: !f.asFile } : f))),
    take: () => {
      update((held) => held.filter((f) => !files.includes(f)));
      return {
        files,
        sent: () => files.forEach((f) => URL.revokeObjectURL(f.objectUrl)),
        putBack: () => update((held) => [...files, ...held].sort((a, b) => a.order - b.order)),
      };
    },
  };
}
