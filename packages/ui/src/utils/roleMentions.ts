// Role mentions read the way the hub reads them (Wavvon-server push.rs,
// `mentioned_roles`): the whole name right after an `@`, spaces included,
// case-insensitive, longest name first. `.` and `-` continue a word only
// before another word character, so `@Staff.` ends a sentence while
// `@Staff-room` names something else. Kept in step so the highlight and the
// live count agree with what the hub notified.

const WORD = /[\p{L}\p{N}_]/u;

function continues(after: string): boolean {
  const c = after[0];
  if (c === undefined) return false;
  if (WORD.test(c)) return true;
  return (c === "." || c === "-") && after.length > 1 && WORD.test(after[1]);
}

/** The role name (as given) matched at `text[at]`, which must be an `@`. */
export function roleAt(text: string, at: number, names: string[]): string | null {
  const rest = text.slice(at + 1).toLowerCase();
  let best: string | null = null;
  for (const name of names) {
    const lower = name.trim().toLowerCase();
    if (!lower || (best && best.length >= name.length)) continue;
    if (rest.startsWith(lower) && !continues(rest.slice(lower.length))) best = name;
  }
  return best;
}

/** Whether `content` mentions any of `names`. */
export function mentionsAnyRole(content: string, names: string[]): boolean {
  if (names.length === 0) return false;
  for (let i = content.indexOf("@"); i !== -1; i = content.indexOf("@", i + 1)) {
    if (roleAt(content, i, names)) return true;
  }
  return false;
}

/** A hub role as the composer and the message view need it. */
export interface MentionRole {
  name: string;
  color: string | null;
  /** Open to mentions by anyone; the rest need `messages.mention_everyone`. */
  mentionable: boolean;
  /** Held by the member, so a mention of it is a mention of them. */
  mine: boolean;
}

/** One row of the composer's `@` popup. */
export type MentionSuggestion =
  | { kind: "user"; key: string; name: string }
  | { kind: "role"; key: string; name: string; color: string | null }
  | { kind: "everyone"; key: string; name: string };

/** The `@` popup for `query`: members, then the roles the member may mention
 *  (mentionable ones, or all with `messages.mention_everyone`), then
 *  `@everyone` with that permission. */
export function mentionSuggestions(
  query: string,
  users: { public_key: string; display_name: string | null }[],
  roles: MentionRole[],
  canMentionEveryone: boolean,
): MentionSuggestion[] {
  const q = query.toLowerCase();
  const people: MentionSuggestion[] = users
    .filter((u) => !!u.display_name && u.display_name.toLowerCase().startsWith(q))
    .slice(0, 8)
    .map((u) => ({ kind: "user", key: u.public_key, name: u.display_name! }));
  const named: MentionSuggestion[] = roles
    .filter((r) => (r.mentionable || canMentionEveryone) && r.name.toLowerCase().startsWith(q))
    .slice(0, 5)
    .map((r) => ({ kind: "role", key: `role:${r.name}`, name: r.name, color: r.color }));
  const all: MentionSuggestion[] = canMentionEveryone && "everyone".startsWith(q)
    ? [{ kind: "everyone", key: "everyone", name: "everyone" }]
    : [];
  return [...people, ...named, ...all];
}
