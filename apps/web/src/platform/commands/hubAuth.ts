import {
  HubError,
  HubUnavailableError,
  WavvonClient,
  deviceIdentity,
  identityFromSeed,
  type Identity,
} from "@wavvon/sdk";
import i18n from "@wavvon/i18n";
import { resolveSessionScope } from "@wavvon/ui";
import { HubApiError } from "../http";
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

export interface HubLoginIdentity {
  seed_hex: string;
  security_nonce: number;
  security_level: number;
  subkey_cert?: unknown;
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

function sdkIdentity(id: HubLoginIdentity): Identity {
  return id.subkey_cert
    ? deviceIdentity({ seed: id.seed_hex, subkeyCert: id.subkey_cert as Parameters<typeof deviceIdentity>[0]["subkeyCert"] })
    : identityFromSeed(id.seed_hex);
}

// One attempt per call: a retrying caller (restore) owns its own schedule, and
// an interactive join must fail fast against a hub that is down.
export function hubClient(opts: HubClientOptions): WavvonClient {
  return new WavvonClient({
    hubUrl: opts.hubUrl,
    identity: sdkIdentity(opts.identity),
    inviteCode: opts.inviteCode,
    challengeToken: opts.challengeToken,
    allianceVoiceGrant: opts.allianceVoiceGrant,
    hubPublicKey: opts.hubPublicKey,
    onHubKeyRotation: opts.onHubKeyRotation,
    securityNonce: opts.identity.security_nonce,
    securityLevel: opts.identity.security_level,
    certifications: (ctx) => presentableCertifications(ctx.authUrl, ctx.masterPubkey, ctx.publicKey),
    retry: { maxAttempts: 1 },
  });
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// A 429 or 5xx that outlasted the client's budget stays a status the caller
// can tell is "not now"; an unreachable hub keeps the message fetchWithTimeout
// used to give.
async function asHubApiError<T>(hubUrl: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof HubError) throw new HubApiError(e.status, e.body);
    if (e instanceof HubUnavailableError) {
      if (e.lastStatus !== undefined) throw new HubApiError(e.lastStatus, e.message);
      throw new Error(i18n.t("errors.could_not_reach", { host: hostOf(hubUrl) }));
    }
    throw e;
  }
}

/** The hub's `/info`, read once per client. The cast is ours: the SDK types the documented fields only. */
export function readHubInfo<T>(client: WavvonClient): Promise<T> {
  return asHubApiError(client.hubUrl, async () => (await client.info()) as unknown as T);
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
