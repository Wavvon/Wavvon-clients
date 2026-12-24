import type { DmMessage, HubEvent, Poll, RsvpStatus } from "../types";

/**
 * Polls and events in a DM (wire-format.md, "DM plaintext"). The hub cannot
 * read a DM, so the poll, every vote, the event and every answer are
 * messages, and the tally is ours: a vote counts when its poll is in the
 * conversation, its options are the poll's and number at most
 * `max_choices`, and it was sent before `ends_at`; a person's latest vote
 * replaces their earlier ones, and an empty one takes it back. Answers to an
 * event count the same way. Who voted is the message's sender, which its
 * signature proves.
 */
export interface DmItems {
  /** The poll each poll message carries, tallied, by message key. */
  pollOf: Map<string, Poll>;
  /** The event each event message carries, tallied, by message key. */
  eventOf: Map<string, HubEvent>;
  /** Our messages the other person's device could not open. */
  unopened: Set<string>;
  /** Votes, answers and notices of unopened messages: none is a line of its own. */
  hidden: Set<string>;
}

export const dmMessageKey = (m: DmMessage) => m.id ?? `${m.timestamp}-${m.sender}`;

export function tallyDmItems(messages: DmMessage[], me: string | null, conversationId: string): DmItems {
  const ordered = [...messages].sort((a, b) => a.timestamp - b.timestamp || (a.id ?? "").localeCompare(b.id ?? ""));
  const polls = new Map<string, { key: string; sender: string; at: number; def: Extract<DmMessage["poll"], { type: "poll" }> }>();
  const events = new Map<string, { key: string; sender: string; at: number; def: Extract<DmMessage["event"], { type: "event" }> }>();
  const votes = new Map<string, Map<string, string[]>>();
  const answers = new Map<string, Map<string, RsvpStatus>>();
  const hidden = new Set<string>();
  const unopened = new Set<string>();

  for (const m of ordered) {
    if (m.poll?.type === "poll" && !polls.has(m.poll.id)) {
      polls.set(m.poll.id, { key: dmMessageKey(m), sender: m.sender, at: m.timestamp, def: m.poll });
    }
    if (m.event?.type === "event" && !events.has(m.event.id)) {
      events.set(m.event.id, { key: dmMessageKey(m), sender: m.sender, at: m.timestamp, def: m.event });
    }
  }
  for (const m of ordered) {
    if (m.unopened) {
      hidden.add(dmMessageKey(m));
      if (m.sender !== me) m.unopened.forEach((id) => unopened.add(id));
    }
    if (m.poll?.type === "vote") {
      hidden.add(dmMessageKey(m));
      const poll = polls.get(m.poll.poll_id)?.def;
      if (!poll) continue;
      const valid = new Set(poll.options.map((o) => o.id));
      const ids = [...new Set(m.poll.option_ids)];
      if (ids.length > poll.max_choices || !ids.every((id) => valid.has(id))) continue;
      if (poll.ends_at !== undefined && m.timestamp >= poll.ends_at) continue;
      const byVoter = votes.get(poll.id) ?? new Map<string, string[]>();
      byVoter.set(m.sender, ids);
      votes.set(poll.id, byVoter);
    }
    if (m.event?.type === "rsvp") {
      hidden.add(dmMessageKey(m));
      if (!events.has(m.event.event_id)) continue;
      const byPerson = answers.get(m.event.event_id) ?? new Map<string, RsvpStatus>();
      byPerson.set(m.sender, m.event.status);
      answers.set(m.event.event_id, byPerson);
    }
  }

  const pollOf = new Map<string, Poll>();
  for (const { key, sender, at, def } of polls.values()) {
    const byVoter = votes.get(def.id) ?? new Map<string, string[]>();
    const mine = me ? byVoter.get(me) ?? [] : [];
    const count = (id: string) => [...byVoter.values()].filter((v) => v.includes(id)).length;
    pollOf.set(key, {
      id: def.id,
      channel_id: conversationId,
      question: def.question,
      options: def.options.map((o) => ({ id: o.id, text: o.text, vote_count: count(o.id), voted: mine.includes(o.id) })),
      total_votes: [...byVoter.values()].filter((v) => v.length > 0).length,
      created_by: sender,
      created_at: at,
      ends_at: def.ends_at ?? null,
      is_deleted: false,
    });
  }

  const eventOf = new Map<string, HubEvent>();
  for (const { key, sender, at, def } of events.values()) {
    const byPerson = answers.get(def.id) ?? new Map<string, RsvpStatus>();
    const counts = { going: 0, maybe: 0, not_going: 0 };
    for (const s of byPerson.values()) counts[s] += 1;
    const mine = me ? byPerson.get(me) : undefined;
    eventOf.set(key, {
      id: def.id,
      channel_id: conversationId,
      creator_pubkey: sender,
      title: def.title,
      description: def.description ?? "",
      starts_at: def.starts_at,
      ends_at: def.ends_at ?? null,
      location: def.location ?? null,
      created_at: at,
      reminder_minutes: null,
      reminder_sent_at: null,
      hub_wide: false,
      propagate_to_children: false,
      rsvp_counts: counts,
      slots: [],
      ...(mine ? { my_rsvp: mine } : {}),
    });
  }
  return { pollOf, eventOf, unopened, hidden };
}
