import {
  WavvonClient,
  deviceIdentity,
  dhScalarFromSeed,
  identityFromSeed,
  type Identity,
  type RetryOptions,
  type Session,
} from "@wavvon/sdk";
import { loadIdentity } from "../identity/store";
import { dmStore } from "./dmStore";
import { allSessions, getSessionClient, setSession, setSessionClient } from "./session";
import { loadSavedHubs, saveToken } from "./storage";

export interface HubLoginIdentity {
  seed_hex: string;
  security_nonce: number;
  security_level: number;
  subkey_cert?: unknown;
  /** A paired device's unwrapped canonical DH scalar. */
  canonical_dh_priv_hex?: string;
}

export function sdkIdentity(id: HubLoginIdentity): Identity {
  return id.subkey_cert
    ? deviceIdentity({
        seed: id.seed_hex,
        subkeyCert: id.subkey_cert as Parameters<typeof deviceIdentity>[0]["subkeyCert"],
        dhScalar: id.canonical_dh_priv_hex ?? dhScalarFromSeed(id.seed_hex),
      })
    : identityFromSeed(id.seed_hex);
}

// A person is waiting on every call: three attempts at most, each bounded by
// the 10 s the old fetch wrapper allowed. The socket's reconnect backoff reads
// the same delays (1 s growing to 30 s).
export const SESSION_RETRY: RetryOptions = {
  maxAttempts: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30_000,
  timeoutMs: 10_000,
};

export interface SessionClientOptions {
  identity?: HubLoginIdentity;
  /** Called with every token the client renews by logging in again (after a 401, or a dead socket). */
  onSession?: (session: Session) => void;
}

function persistRenewedToken(hubUrl: string, previous: string, renewed: string): void {
  const owner = allSessions().find((s) => s.hub_url === hubUrl && s.token === previous);
  if (!owner) return;
  const remember = loadSavedHubs().find((h) => h.hub_id === owner.hub_id)?.remember_token ?? false;
  setSession(owner.hub_id, { ...owner, token: renewed });
  saveToken(owner.hub_id, renewed, remember);
}

/**
 * The SDK client behind a token: REST (bearer, retry, one re-login on a 401)
 * and the event stream. Unknown tokens get a client for the active identity;
 * a token of another account passes that account's identity and its own
 * renewal hook.
 */
export async function clientForToken(
  hubUrl: string,
  token: string,
  opts: SessionClientOptions = {},
): Promise<WavvonClient> {
  const known = getSessionClient(hubUrl, token);
  if (known) return known;

  const identity = opts.identity ?? (await loadIdentity());
  if (!identity) throw new Error("No identity");

  let current = token;
  const capabilities = allSessions().find((s) => s.hub_url === hubUrl && s.token === token)?.capabilities;
  const client = new WavvonClient({
    hubUrl,
    identity: sdkIdentity(identity),
    session: { token, scope: "member", canonicalPubkey: "" },
    retry: SESSION_RETRY,
    capabilities,
    dhPins: dmStore(),
    securityNonce: identity.security_nonce,
    securityLevel: identity.security_level,
    onSession: (session) => {
      setSessionClient(hubUrl, session.token, client);
      if (opts.onSession) opts.onSession(session);
      else persistRenewedToken(hubUrl, current, session.token);
      current = session.token;
    },
  });
  setSessionClient(hubUrl, token, client);
  return client;
}
