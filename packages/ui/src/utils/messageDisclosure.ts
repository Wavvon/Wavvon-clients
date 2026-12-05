/** Where an outgoing webhook sends message content, as the hub's `/info` says
 *  (`message_disclosures`, capability `webhooks.disclosure`). */
export interface MessageDisclosure {
  host: string;
  /** Channels `@everyone` can view, by name. */
  channels: string[];
  /** Covered channels `@everyone` cannot view: the hub counts them, never names them. */
  privateChannels: number;
  /** A hub-scope subscription: every channel. */
  allChannels: boolean;
}

export interface WireDisclosure {
  host?: string;
  channels?: { id?: string; name?: string }[];
  private_channels?: number;
  all_channels?: boolean;
}

/** The disclosures in an `/info` answer; null when the hub does not advertise
 *  them, so an older hub shows nothing rather than "nothing leaves". */
export function readDisclosures(answer: unknown): MessageDisclosure[] | null {
  const info = answer as { capabilities?: string[]; message_disclosures?: WireDisclosure[] } | null | undefined;
  if (!info?.capabilities?.includes("webhooks.disclosure")) return null;
  return (info.message_disclosures ?? [])
    .map((d) => ({
      host: d.host ?? "",
      channels: (d.channels ?? []).map((c) => c.name ?? "").filter((n) => n !== ""),
      privateChannels: d.private_channels ?? 0,
      allChannels: !!d.all_channels,
    }))
    .filter((d) => d.host !== "" && (d.allChannels || d.channels.length > 0 || d.privateChannels > 0));
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The channels part of a disclosure line ("#meteo, #news and 2 private
 *  channels"), in the reader's language. */
export function disclosureChannels(d: MessageDisclosure, t: Translate, language: string): string {
  if (d.allChannels) return t("hub_card.disclosure.all_channels");
  const parts = d.channels.map((name) => `#${name}`);
  if (d.privateChannels > 0) parts.push(t("hub_card.disclosure.private_channels", { count: d.privateChannels }));
  return joinList(parts, language);
}

/** "a, b and c" in the reader's language. */
export function joinList(parts: string[], language: string): string {
  // Intl.ListFormat is ES2021, past the apps' TypeScript lib.
  const { ListFormat } = Intl as unknown as {
    ListFormat?: new (locale: string, options: { type: "conjunction" }) => { format: (items: string[]) => string };
  };
  try {
    if (ListFormat) return new ListFormat(language, { type: "conjunction" }).format(parts);
  } catch {
    // An invalid locale tag: fall back to a plain join.
  }
  return parts.join(", ");
}

/** The whole line as plain text, for quoting it outside the card. */
export function disclosureText(d: MessageDisclosure, t: Translate, language: string): string {
  return t("hub_card.disclosure.line", { channels: disclosureChannels(d, t, language), host: d.host }).replace(/<\/?host>/g, "");
}
