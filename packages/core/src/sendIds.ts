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

/** Everything sent carries an id made here, which the hub adopts: the same id
 *  again changes nothing there (decisions.md, "Every message is idempotent").
 *  A failed send may have been stored and only its answer lost, so sending the
 *  same thing to the same place again keeps the id; anything else is new. */
export class SendIds {
  private readonly unsure = new Map<string, { what: string; id: string }>();

  async send<T>(place: string, what: unknown, run: (id: string) => Promise<T>): Promise<T> {
    const key = JSON.stringify(what);
    const failed = this.unsure.get(place);
    // Taken while it runs: the same words sent twice in a row are two messages.
    this.unsure.delete(place);
    const id = failed?.what === key ? failed.id : newId();
    try {
      return await run(id);
    } catch (e) {
      this.unsure.set(place, { what: key, id });
      throw e;
    }
  }

  /** The id of the last send to `place` that failed. */
  failedId(place: string): string | undefined {
    return this.unsure.get(place)?.id;
  }

  /** What is sent to `place` next is new, even with the same words. */
  forget(place: string): void {
    this.unsure.delete(place);
  }

  clear(): void {
    this.unsure.clear();
  }
}

/** The chats' one; a composer that opens and closes keeps its own. */
export const sendIds = new SendIds();

/** What makes a picked file the same one at the next attempt. */
export function fileKey(f: File): [string, number, number] {
  return [f.name, f.size, f.lastModified];
}
