import type { WavvonClient } from "@wavvon/sdk";
import { hubCall, hubCallWithToken } from "./http";
import { activeSession } from "./session";
import { loadToken, saveToken } from "./storage";
import { hubClient, loginToHub } from "./commands/hubAuth";
import { loginIdentity } from "./hubClients";
import { getActiveAccountId, type IdentityRecord } from "../identity/store";

async function tokenForAccount(account: IdentityRecord, hub_url: string, hub_id: string): Promise<string> {
  const cached = loadToken(hub_id, account.id);
  if (cached) return cached;

  const res = await loginToHub(hubClient({ hubUrl: hub_url, identity: await loginIdentity(account) }));
  // Not "remember me" — this token was acquired transparently in the
  // background, not through a flow the user saw a remember-me choice for.
  saveToken(hub_id, res.token, false, account.id);
  return res.token;
}

// One typed SDK operation against the ACTIVE hub, but presenting whichever local
// account is being MANAGED rather than the one currently switched into (see
// AccountTab.tsx's "Managing" selector). This is the mechanism behind
// "manage any on-device account without switching" for hub-side state that
// is session-bound (dm-blocks) rather than
// signature-authoritative (home hubs, device certs — those just get signed
// locally with the selected account's own master seed and don't need this).
//
// When the selected account IS the active one this is just hubCall — no
// separate token, no separate session, nothing extra cached.
export async function hubCallAs<T>(
  account: IdentityRecord,
  run: (rest: WavvonClient["rest"]) => Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  if (account.id === getActiveAccountId()) {
    return hubCall(run);
  }
  const { hub_url, hub_id } = activeSession();
  const token = await tokenForAccount(account, hub_url, hub_id);
  return hubCallWithToken(hub_url, token, run, {
    identity: await loginIdentity(account),
    onSession: (renewed) => saveToken(hub_id, renewed.token, false, account.id),
  });
}
