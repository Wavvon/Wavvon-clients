export interface PollOptionWire {
  id: string;
  text: string;
}

/** A poll's options as the hub sent them: a list, or the same list
 *  JSON-encoded as a string from a hub before 0.13 (Wavvon-server#718). */
export function pollOptionsOf(raw: unknown): PollOptionWire[] {
  const value: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
  return Array.isArray(value) ? (value as PollOptionWire[]) : [];
}
