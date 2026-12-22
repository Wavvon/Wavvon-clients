import { hubCall } from "../http";
import { activeHubCapabilities } from "../session";
import { fetchAllPages, LIST_CURSOR_CAP, LIST_MAX_PAGES, LIST_PAGE_SIZE, pageQuery } from "./paged";
import type { Poll } from "@shared/types";

export async function createPoll(
  channelId: string,
  question: string,
  options: string[],
  endsAt?: number,
): Promise<Poll> {
  const optionObjects = options.map((text, i) => ({ id: String(i), text }));
  const raw = (await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/polls", {
      params: { path: { channel_id: channelId } },
      body: { question, options: optionObjects, ends_at: endsAt ?? null },
    }),
  )) as unknown as Record<string, unknown>;
  const rawOptions: Array<{ id: string; text: string }> =
    typeof raw.options === "string" ? JSON.parse(raw.options as string) : (raw.options as Array<{ id: string; text: string }>);
  const poll: Poll = {
    id: raw.id as string,
    channel_id: raw.channel_id as string,
    question: raw.question as string,
    options: rawOptions.map((o) => ({ id: o.id, text: o.text, vote_count: 0, voted: false })),
    total_votes: 0,
    created_by: (raw.creator_pubkey ?? "") as string,
    created_at: raw.created_at as number,
    ends_at: (raw.ends_at ?? null) as number | null,
    is_deleted: false,
  };
  return poll;
}

export async function getPolls(channelId: string): Promise<Poll[]> {
  return fetchAllPages<Poll>({
    capabilities: activeHubCapabilities(),
    capability: LIST_CURSOR_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (p) => p.id,
    fetchPage: async (params) =>
      (await hubCall((rest) =>
        rest.GET("/channels/{channel_id}/polls", {
          params: { path: { channel_id: channelId }, query: pageQuery(params) },
        }),
      )) as unknown as Poll[],
    label: "getPolls",
  });
}

export async function votePoll(pollId: string, optionId: string): Promise<Poll> {
  await hubCall((rest) =>
    rest.POST("/polls/{poll_id}/vote", {
      params: { path: { poll_id: pollId } },
      body: { option_ids: [optionId] },
    }),
  );
  const raw = (await hubCall((rest) =>
    rest.GET("/polls/{poll_id}", { params: { path: { poll_id: pollId } } }),
  )) as unknown as Record<string, unknown>;
  // The hub flattens the poll into the response body (PollWithTotals).
  const rawPoll = raw;
  const rawOptions: Array<{ id: string; text: string }> =
    typeof rawPoll.options === "string" ? JSON.parse(rawPoll.options as string) : (rawPoll.options as Array<{ id: string; text: string }>);
  const totals = (raw.totals ?? {}) as Record<string, number>;
  const yourVote = (raw.your_vote ?? []) as string[];
  const totalVotes = Object.values(totals).reduce((s, v) => s + v, 0);
  const poll: Poll = {
    id: rawPoll.id as string,
    channel_id: rawPoll.channel_id as string,
    question: rawPoll.question as string,
    options: rawOptions.map((o) => ({
      id: o.id,
      text: o.text,
      vote_count: totals[o.id] ?? 0,
      voted: yourVote.includes(o.id),
    })),
    total_votes: totalVotes,
    created_by: (rawPoll.creator_pubkey ?? "") as string,
    created_at: rawPoll.created_at as number,
    ends_at: (rawPoll.ends_at ?? null) as number | null,
    is_deleted: false,
  };
  return poll;
}

export async function deletePoll(pollId: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/polls/{poll_id}", { params: { path: { poll_id: pollId } } }));
}

// Polls in an alliance channel (hub capability `alliance.polls`): the
// caller's own hub relays them to the hub that owns the channel.

export async function getAlliancePolls(allianceId: string, channelId: string): Promise<Poll[]> {
  return fetchAllPages<Poll>({
    capabilities: activeHubCapabilities(),
    capability: LIST_CURSOR_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (p) => p.id,
    fetchPage: async (params) =>
      (await hubCall((rest) =>
        rest.GET("/alliances/{alliance_id}/channels/{channel_id}/polls", {
          params: { path: { alliance_id: allianceId, channel_id: channelId }, query: pageQuery(params) },
        }),
      )) as unknown as Poll[],
    label: "getAlliancePolls",
  });
}

export async function createAlliancePoll(
  allianceId: string,
  channelId: string,
  question: string,
  options: string[],
): Promise<Poll> {
  const optionObjects = options.map((text, i) => ({ id: String(i), text }));
  const raw = (await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/channels/{channel_id}/polls", {
      params: { path: { alliance_id: allianceId, channel_id: channelId } },
      body: { question, options: optionObjects, ends_at: null },
    }),
  )) as unknown as Record<string, unknown>;
  const rawOptions: Array<{ id: string; text: string }> =
    typeof raw.options === "string" ? JSON.parse(raw.options as string) : (raw.options as Array<{ id: string; text: string }>);
  return {
    id: raw.id as string,
    channel_id: raw.channel_id as string,
    question: raw.question as string,
    options: rawOptions.map((o) => ({ id: o.id, text: o.text, vote_count: 0, voted: false })),
    total_votes: 0,
    created_by: (raw.creator_pubkey ?? "") as string,
    created_at: raw.created_at as number,
    ends_at: (raw.ends_at ?? null) as number | null,
    is_deleted: false,
  };
}

/** Votes, then reads the poll back from the channel's list: an alliance has
 *  no single-poll route, and the totals are the owning hub's. */
export async function voteAlliancePoll(
  allianceId: string,
  channelId: string,
  pollId: string,
  optionId: string,
): Promise<Poll> {
  await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/channels/{channel_id}/polls/{poll_id}/vote", {
      params: { path: { alliance_id: allianceId, channel_id: channelId, poll_id: pollId } },
      body: { option_ids: [optionId] },
    }),
  );
  const poll = (await getAlliancePolls(allianceId, channelId)).find((p) => p.id === pollId);
  if (!poll) throw new Error("Poll not found");
  return poll;
}
