import { WavvonClient } from "@wavvon/sdk";
import { resolveSessionScope } from "@wavvon/ui";
import { asHubApiError, orNotAHub } from "../http";
import { type HubLoginIdentity } from "../hubClients";
import { presentableCertifications } from "./certifications";

// Login for every path that needs a hub token (add, restore, re-auth, a
// non-active account, an alliance visit) is the SDK's WavvonClient: challenge,
// the bound-scheme server key, farm auth, the invite redemption a farm token
// needs, key-rotation checks. This file only gives it our identity record and
// maps its errors back to HubApiError, which the rest of the app switches on.

export interface HubTokenResult {
  token: string;
  canonicalPubkey?: string;
  scope: "member" | "lobby";
}

export interface HubClientOptions {
  hubUrl: string;
  identity: HubLoginIdentity;
  inviteCode?: string;
  challengeToken?: string;
  allianceVoiceGrant?: unknown;
  /** The key this hub is saved under: an unendorsed change throws HubIdentityChangedError. */
  hubPublicKey?: string;
  onHubKeyRotation?: (oldPubkey: string, newPubkey: string) => void;
}

// One attempt per call: a retrying caller (restore) owns its own schedule, and
// an interactive join must fail fast against a hub that is down.
export function hubClient(opts: HubClientOptions): WavvonClient {
  return new WavvonClient({
    hubUrl: opts.hubUrl,
    identity: opts.identity.keys,
    inviteCode: opts.inviteCode,
    challengeToken: opts.challengeToken,
    allianceVoiceGrant: opts.allianceVoiceGrant,
    hubPublicKey: opts.hubPublicKey,
    onHubKeyRotation: opts.onHubKeyRotation,
    securityNonce: opts.identity.security_nonce,
    securityLevel: opts.identity.security_level,
    certifications: (ctx) => presentableCertifications(ctx.authUrl, ctx.identityId, opts.identity.accountId),
    retry: { maxAttempts: 1 },
  });
}

/** The hub's `/info`, read once per client. The cast is ours: the SDK types the documented fields only. */
export function readHubInfo<T>(client: WavvonClient): Promise<T> {
  return orNotAHub(client.hubUrl, () => asHubApiError(client.hubUrl, async () => (await client.info()) as unknown as T));
}

export function loginToHub(client: WavvonClient): Promise<HubTokenResult> {
  return asHubApiError(client.hubUrl, async () => {
    const session = await client.login();
    return {
      token: session.token,
      canonicalPubkey: session.canonicalPubkey,
      scope: resolveSessionScope(session.scope),
    };
  });
}
