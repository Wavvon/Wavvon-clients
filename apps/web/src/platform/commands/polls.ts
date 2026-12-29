import { pollOptionsOf } from "@wavvon/core";
import { hubCall } from "../http";
import { activeHubCapabilities } from "../session";
import { fetchAllPages, LIST_CURSOR_CAP, LIST_MAX_PAGES, LIST_PAGE_SIZE, pageQuery } from "./paged";
import type { Poll } from "@shared/types";

export async function createPoll(
  channelId: string,
  question: string,
  options: string[],
  id: string,
  endsAt?: number,
): Promise<Poll> {
  const optionObjects = options.map((text, i) => ({ id: String(i), text }));
  const raw = (await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/polls", {
      params: { path: { channel_id: channelId } },
      body: { id, question, options: optionObjects, ends_at: endsAt ?? null },
    }),
  )) as unknown as Record<string, unknown>;
  const rawOptions: Array<{ id: string; text: string }> =
    pollOptionsOf(raw.options);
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

/** `channelId` lets the hub find a poll of an allied channel, as in every call here that names none in its path. */
export async function votePoll(pollId: string, optionId: string, channelId?: string): Promise<Poll> {
  await hubCall((rest) =>
    rest.POST("/polls/{poll_id}/vote", {
      params: { path: { poll_id: pollId }, query: { channel_id: channelId } },
      body: { option_ids: [optionId] },
    }),
  );
  const raw = (await hubCall((rest) =>
    rest.GET("/polls/{poll_id}", { params: { path: { poll_id: pollId }, query: { channel_id: channelId } } }),
  )) as unknown as Record<string, unknown>;
  // The hub flattens the poll into the response body (PollWithTotals).
  const rawPoll = raw;
  const rawOptions: Array<{ id: string; text: string }> =
    pollOptionsOf(rawPoll.options);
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

export async function deletePoll(pollId: string, channelId?: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/polls/{poll_id}", { params: { path: { poll_id: pollId }, query: { channel_id: channelId } } }),
  );
}
