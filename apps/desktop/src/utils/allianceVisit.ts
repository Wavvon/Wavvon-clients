import { invoke } from "@tauri-apps/api/core";

// A voice room of an allied hub, its shares and its cameras are reached on a
// session of their own with that hub, held by the shell (visits.rs). Whoever
// needs the room here shares one.

export interface VisitLease {
  /** Stands where a hub id does, in the shell's commands and events. */
  linkId: string;
  release: () => void;
}

const PREFIX = "visit:";
/** Long enough for a last frame (leaving, closing a share) to go out, and for
 *  a room left and joined again to keep its session. */
const LINGER_MS = 1000;

const visits = new Map<string, { opening: Promise<string>; holders: number }>();

export function isVisit(linkId: string): boolean {
  return linkId.startsWith(PREFIX);
}

/** The visit to an allied room, opened if nobody here holds one. `agree` is
 *  asked before anything reaches the other hub; null when refused. */
export async function openVisit(
  allianceId: string,
  channelId: string,
  agree: () => Promise<boolean>,
): Promise<VisitLease | null> {
  const linkId = PREFIX + channelId;
  if (!visits.has(linkId) && !(await agree())) return null;
  let held = visits.get(linkId);
  if (!held) {
    const made = { opening: invoke<string>("open_visit", { allianceId, channelId }), holders: 0 };
    visits.set(linkId, made);
    made.opening.catch(() => { if (visits.get(linkId) === made) visits.delete(linkId); });
    held = made;
  }
  const mine = held;
  mine.holders++;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    mine.holders--;
    setTimeout(() => {
      if (mine.holders > 0 || visits.get(linkId) !== mine) return;
      visits.delete(linkId);
      void invoke("close_visit", { visitId: linkId }).catch(() => {});
    }, LINGER_MS);
  };
  try {
    await mine.opening;
    return { linkId, release };
  } catch (e) {
    release();
    throw e;
  }
}

/** The shell ended it for good: the next one who needs the room starts over. */
export function forgetVisit(linkId: string): void {
  visits.delete(linkId);
}

/** Account switch: the shell has closed them all. */
export function forgetVisits(): void {
  visits.clear();
}
