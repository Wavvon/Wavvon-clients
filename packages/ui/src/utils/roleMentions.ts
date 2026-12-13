import { nameAt } from "@wavvon/core";

// Role mentions read the way the hub reads them (`nameAt` in @wavvon/core,
// the same rule as member names). Kept in step so the highlight and the live
// count agree with what the hub notified.

/** The role name (as given) matched at `text[at]`, which must be an `@`. */
export function roleAt(text: string, at: number, names: string[]): string | null {
  return nameAt(text, at, names);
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
