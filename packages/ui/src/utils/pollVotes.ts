import type { Poll } from "../types";

/** Window event a vote on the open hub raises; an open channel counts it. */
export const POLL_VOTES = "wavvon:poll-votes";

/** Window event raised when a poll of the open hub is deleted: `{ poll_id }`. */
export const POLL_DELETED = "wavvon:poll-deleted";

export interface PollVotes {
  channel_id: string;
  poll_id: string;
  totals: Record<string, number>;
}

/** The poll with the counts the hub sent. Who voted is not in them, so the
 *  reader's own mark stays. */
export function withVotes(poll: Poll, votes: PollVotes): Poll {
  if (poll.id !== votes.poll_id) return poll;
  return {
    ...poll,
    options: poll.options.map((o) => ({ ...o, vote_count: votes.totals[o.id] ?? 0 })),
    total_votes: Object.values(votes.totals).reduce((a, b) => a + b, 0),
  };
}
