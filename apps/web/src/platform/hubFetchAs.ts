import { hubFetch, hubFetchWithToken } from "./http";
import { activeSession } from "./session";
import { loadToken, saveToken } from "./storage";
import { hubClient, loginToHub } from "./commands/hubAuth";
import { getActiveAccountId, type IdentityRecord } from "../identity/store";

async function tokenForAccount(account: IdentityRecord, hub_url: string, hub_id: string): Promise<string> {
  const cached = loadToken(hub_id, account.id);
  if (cached) return cached;

  const res = await loginToHub(hubClient({ hubUrl: hub_url, identity: account }));
  // Not "remember me" — this token was acquired transparently in the
  // background, not through a flow the user saw a remember-me choice for.
  saveToken(hub_id, res.token, false, account.id);
  return res.token;
}

// Authenticated fetch against the ACTIVE hub, but presenting whichever local
// account is being MANAGED rather than the one currently switched into (see
// AccountTab.tsx's "Managing" selector). This is the mechanism behind
// "manage any on-device account without switching" for hub-side state that
// is session-bound (dm-blocks) rather than
// signature-authoritative (home hubs, device certs — those just get signed
// locally with the selected account's own master seed and don't need this).
//
// When the selected account IS the active one this is just hubFetch — no
// separate token, no separate session, nothing extra cached.
export async function hubFetchAs(
  account: IdentityRecord,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  if (account.id === getActiveAccountId()) {
    return hubFetch(path, init);
  }
  const { hub_url, hub_id } = activeSession();
  const token = await tokenForAccount(account, hub_url, hub_id);
  return hubFetchWithToken(hub_url, token, path, init, {
    identity: account,
    onSession: (renewed) => saveToken(hub_id, renewed.token, false, account.id),
  });
}
