import i18n from "@wavvon/i18n";
import { UnsupportedByHubError, VoiceError } from "@wavvon/sdk";
import { identityErrorText, voiceTransportFailure } from "@wavvon/ui";
import { HubApiError } from "./http";

/** The voice transport never became ready. `elapsedMs` is from the join to
 *  the failure, which is what tells a refusal from silence apart. */
export class VoiceTransportError extends Error {
  constructor(
    readonly url: string,
    readonly reason: string,
    readonly detail: string,
    readonly elapsedMs: number,
  ) {
    super(`Voice transport to ${url} failed after ${elapsedMs} ms: ${reason}${detail ? ` (${detail})` : ""}`);
    this.name = "VoiceTransportError";
  }
}

/** What the SDK throws, in the terms the failure sentences are written in.
 *  `startedAt` is `performance.now()` at the start of the join. */
export function asVoiceFailure(e: unknown, hubUrl: string, startedAt: number): unknown {
  const elapsed = Math.round(performance.now() - startedAt);
  if (e instanceof VoiceError && e.kind === "transport") return new VoiceTransportError(hubUrl, e.kind, e.message, elapsed);
  if (e instanceof UnsupportedByHubError) return new VoiceTransportError(hubUrl, "unsupported", e.message, 0);
  return e;
}

export type VoiceFailure = "transport" | "join_refused" | "other";

export function classifyVoiceFailure(e: unknown): VoiceFailure {
  if (e instanceof VoiceTransportError) return "transport";
  if (e instanceof HubApiError || (e instanceof VoiceError && e.kind === "refused")) return "join_refused";
  return "other";
}

/** A translated sentence saying what happened and who can fix it. The
 *  technical detail goes to the console, where an operator can ask for it. */
export function voiceErrorMessage(e: unknown): string {
  console.warn("[voice]", e);
  // Voice keys come from the identity layer, which runs on a home hub.
  if (e instanceof Error && (e.name === "NoHomeHubError" || e.name === "NotOnHomeHubError")) return identityErrorText(e);
  switch (classifyVoiceFailure(e)) {
    case "transport": {
      const { key, params } = voiceTransportFailure((e as VoiceTransportError).url, (e as VoiceTransportError).elapsedMs);
      return i18n.t(key, params);
    }
    case "join_refused":
      return i18n.t("voice.error.join_refused", { reason: (e as Error).message });
    default:
      return i18n.t("voice.error.generic");
  }
}
