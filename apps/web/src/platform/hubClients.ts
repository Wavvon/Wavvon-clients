import { WavvonClient, type IdentityKeys, type RetryOptions, type Session } from "@wavvon/sdk";
import { identityKeys, loadIdentity, type IdentityRecord } from "../identity/store";
import { keyStoreFor } from "./keyStore";
import { allSessions, getSessionClient, setSession, setSessionClient } from "./session";
import { loadSavedHubs, saveToken } from "./storage";

/** What a login needs: the device's keys (they present the cert and the
 *  control chain) and the proof of work, plus whose key store the device
 *  layer uses. */
export interface HubLoginIdentity {
  accountId: string;
  keys: IdentityKeys;
  security_nonce: number;
  security_level: number;
}

/** The login identity of a stored account. */
export async function loginIdentity(record: IdentityRecord): Promise<HubLoginIdentity> {
  return {
    accountId: record.id,
    keys: await identityKeys(record),
    security_nonce: record.security_nonce,
    security_level: record.security_level,
  };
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

  let identity = opts.identity;
  if (!identity) {
    const record = await loadIdentity();
    if (!record) throw new Error("No identity");
    identity = await loginIdentity(record);
  }

  let current = token;
  const capabilities = allSessions().find((s) => s.hub_url === hubUrl && s.token === token)?.capabilities;
  const client = new WavvonClient({
    hubUrl,
    identity: identity.keys,
    session: { token, scope: "member", canonicalPubkey: "" },
    retry: SESSION_RETRY,
    capabilities,
    keyStore: keyStoreFor(identity.accountId),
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
  // Every client of the account has its own device layer over one key store:
  // the first one makes this install's device DM key, the rest must find it
  // rather than each make one.
  let made = deviceKeyMade.get(identity.accountId);
  if (!made) {
    made = client.devices().ownKey().catch(() => undefined);
    deviceKeyMade.set(identity.accountId, made);
  }
  await made;
  return client;
}

const deviceKeyMade = new Map<string, Promise<unknown>>();
