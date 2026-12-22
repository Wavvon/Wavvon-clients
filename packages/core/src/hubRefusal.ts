export type HubRefusalKind = "invite_required" | "banned" | "other";

export interface HubRefusal {
  kind: HubRefusalKind;
  reason: string;
}

// 403 bodies that mean "this session is confined", not "the hub refused you":
// each has its own screen or is a scope guard on a route the shell never loads.
const NOT_A_REFUSAL = [
  "lobby_scope_confined",
  "mini_app_scope_confined",
  "alliance_voice_scope",
  "Account is pending admin approval",
];

/** Reads a failed hub request. Only an HTTP 403 can be a refusal — a network
 *  error or 5xx says nothing about admission, so it must stay "unknown". */
export function classifyHubRefusal(status: number, message: string): HubRefusal | null {
  if (status !== 403 || NOT_A_REFUSAL.includes(message)) return null;
  if (message === "This hub requires an invite code") return { kind: "invite_required", reason: message };
  if (message === "User is banned" || message === "Access denied") return { kind: "banned", reason: message };
  return { kind: "other", reason: message };
}

/** The i18n key for a join the hub refused in words the client knows, or
 *  null to show the hub's own text. Matched as a substring: the web client
 *  sees the hub's body, the desktop shell an error string wrapping it. */
export function joinRefusalKey(e: unknown): string | null {
  const text = String(e instanceof Error ? e.message : e);
  if (text.includes("This hub requires an invite code")) return "hub.refused.reason_invite_required";
  return null;
}

/** The owning hub of an alliance channel refused a visitor's voice grant
 *  because nothing the visitor's alliance roles hold there includes
 *  `voice.join`. Matched as a substring: the web client sees the hub's body,
 *  the desktop shell an error string wrapping it. */
export function isVoiceJoinNotGranted(e: unknown): boolean {
  return String(e instanceof Error ? e.message : e).includes("voice_join_not_granted");
}

/** The owning hub of an alliance channel refused a visitor's read (messages,
 *  forum posts, one post) because the visitor's alliance roles are not granted
 *  `messages.read` there. A closed channel, not a broken one; writing is a
 *  separate permission and may still be open. Matched like the voice one. */
export function isAllianceReadNotGranted(e: unknown): boolean {
  return String(e instanceof Error ? e.message : e).includes("alliance_read_not_granted");
}

/** The hub that owns an alliance channel did not answer the member's hub
 *  (502, Wavvon-server#729): the channel is there but out of reach for now,
 *  not gone. Matched by its code or its English text. */
export function isAllianceOwnerUnreachable(e: unknown): boolean {
  const text = String(e instanceof Error ? e.message : e);
  return text.includes("alliance_owner_unreachable") || text.includes("The hub that owns this alliance channel did not answer");
}
