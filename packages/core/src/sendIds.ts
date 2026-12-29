/** A v4 UUID. `crypto.randomUUID` exists only on a secure page, and a hub may
 *  be served over plain http. */
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

interface Unsure {
  what: string;
  id: string;
  draft: boolean;
  /** Read back after a reload: of what was sent, the box still has the text only. */
  restored?: boolean;
}

/** The text of what was sent; a chat sends [text, files, reply]. */
function textOf(what: unknown): string | null {
  return Array.isArray(what) && typeof what[0] === "string" ? what[0].trim() : null;
}

/** Whether `what` is a chat's text and nothing else. */
function onlyText(what: unknown): boolean {
  return Array.isArray(what) && what.slice(1).every((x) => x == null || (Array.isArray(x) && x.length === 0));
}

/** Where one account's unsent ids are kept on this device. */
export interface KeptText {
  read: () => string | null;
  write: (value: string) => void;
}

/** Everything sent carries an id made here, which the hub adopts: the same id
 *  again changes nothing there (decisions.md, "Every message is idempotent").
 *  A failed send may have been stored and only its answer lost, so sending the
 *  same thing to the same place again keeps the id; anything else is new. */
export class SendIds {
  private unsure = new Map<string, Unsure>();
  private kept: KeptText | null = null;

  /** Continues from what `kept` holds and writes there from now on. The text
   *  of a box outlives a reload as a draft, so its id has to as well. */
  keepIn(kept: KeptText): void {
    this.kept = kept;
    try {
      this.unsure = new Map(Object.entries(JSON.parse(kept.read() ?? "{}") as Record<string, Unsure>));
      for (const u of this.unsure.values()) u.restored = true;
    } catch {
      this.unsure = new Map();
    }
  }

  private save(): void {
    this.kept?.write(JSON.stringify(Object.fromEntries([...this.unsure].filter(([, u]) => u.draft))));
  }

  /** `draft`: what is sent comes from a box whose text survives a reload. */
  async send<T>(place: string, what: unknown, run: (id: string) => Promise<T>, draft = false) {
    const key = JSON.stringify(what);
    // The account may be switched while this runs: the failure is still its own.
    const { unsure } = this;
    const failed = unsure.get(place);
    // Taken while it runs: the same words sent twice in a row are two messages.
    unsure.delete(place);
    const again = !!failed && (failed.what === key
      || (!!failed.restored && onlyText(what) && !!textOf(what) && textOf(what) === textOf(JSON.parse(failed.what))));
    const id = again ? failed.id : newId();
    try {
      const sent = await run(id);
      if (failed && this.unsure === unsure) this.save();
      return sent;
    } catch (e) {
      unsure.set(place, { what: key, id, draft });
      if (this.unsure === unsure) this.save();
      throw e;
    }
  }

  /** The box still holds `text` that failed to go, and yet it is among `items`. */
  arrived(place: string, text: string, items: { id: string }[]): boolean {
    const failed = this.unsure.get(place);
    if (!failed || !text.trim() || !items.some((m) => m.id === failed.id)) return false;
    return textOf(JSON.parse(failed.what)) === text.trim();
  }

  /** The id of the last send to `place` that failed. */
  failedId(place: string): string | undefined {
    return this.unsure.get(place)?.id;
  }

  /** What is sent to `place` next is new, even with the same words. */
  forget(place: string): void {
    if (this.unsure.delete(place)) this.save();
  }
}

/** The chats' one; a composer that opens and closes keeps its own. */
export const sendIds = new SendIds();

/** `list` with `sent` where its time puts it: what is sent again may be an
 *  old message, already followed by newer ones. */
export function withSent<T extends { id: string; created_at: number }>(list: T[], sent: T): T[] {
  if (list.some((m) => m.id === sent.id)) return list;
  let at = list.length;
  while (at > 0 && list[at - 1]!.created_at > sent.created_at) at--;
  return [...list.slice(0, at), sent, ...list.slice(at)];
}

/** What makes a picked file the same one at the next attempt. */
export function fileKey(f: File): [string, number, number] {
  return [f.name, f.size, f.lastModified];
}
