// `Intl.supportedValuesOf` isn't in every configured lib target here yet
// (TS lib.esnext.intl); cast locally rather than widen the whole app's lib
// set for one feature-detected call.
const supportedValuesOf = (Intl as unknown as { supportedValuesOf?: (key: "timeZone") => string[] }).supportedValuesOf;

export interface TimeZoneOption {
  /** The IANA name, which is what the hub stores. */
  zone: string;
  /** "UTC+01:00"; "UTC+00:00" for a zero offset. */
  offsetLabel: string;
  offsetMinutes: number;
}

/** The current offset of `zone`, as minutes east of UTC and as "UTC+01:00". Computed for `at`, so it follows daylight saving. */
export function zoneOffset(zone: string, at: Date = new Date()): { minutes: number; label: string } {
  let name = "GMT";
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName");
    if (part) name = part.value;
  } catch {
    // an unknown zone reads as UTC rather than breaking the list
  }
  const m = /^GMT([+-])(\d{2}):(\d{2})$/.exec(name);
  // Engines print a zero offset as "GMT" or "GMT+00:00"; both read as zero.
  if (!m) return { minutes: 0, label: "UTC+00:00" };
  const minutes = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) || 0;
  return { minutes, label: minutes === 0 ? "UTC+00:00" : `UTC${m[1]}${m[2]}:${m[3]}` };
}

/** Every zone the runtime knows, sorted by current offset then by name; null where the runtime cannot list them. */
export function timeZoneOptions(at: Date = new Date(), zones?: string[]): TimeZoneOption[] | null {
  const list = zones ?? (typeof supportedValuesOf === "function" ? supportedValuesOf("timeZone") : null);
  if (!list) return null;
  return list
    .map((zone) => {
      const { minutes, label } = zoneOffset(zone, at);
      return { zone, offsetLabel: label, offsetMinutes: minutes };
    })
    .sort((a, b) => a.offsetMinutes - b.offsetMinutes || a.zone.localeCompare(b.zone));
}
