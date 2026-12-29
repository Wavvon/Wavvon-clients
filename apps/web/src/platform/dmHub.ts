import type { WavvonClient } from "@wavvon/sdk";
import { hubCallWithToken } from "./http";
import { homeHubClient, homeHubSession, resetOwnHomeHubs } from "./commands/identity";
import type { HubSession } from "./session";

// Which hub a DM lives on: a **home hub** of the user, never whichever hub is
// on screen (home-hub.md, "DM delivery"). A sender's hub walks the
// recipient's home hub list, so an inbound DM lands on a home hub.
//
// There is no fallback. An identity with no home hub has no DMs: they are
// shown disabled with the reason until the user picks one
// (identity-control-ux.md §1). Nothing picks a hub for them.

/** Called when the session map is torn down (account switch, sign-out). */
export function resetDmHubCache(): void {
  resetOwnHomeHubs();
}

/** The session DM traffic uses: the first home hub this client is on.
 *  Throws `NoHomeHubError` with no home hub, `NotOnHomeHubError` when none
 *  of them is connected. */
export function dmSession(): Promise<HubSession> {
  return homeHubSession();
}

/** The SDK client of the DM hub. */
export function dmClient(): Promise<WavvonClient> {
  return homeHubClient();
}

/** `hubCall`, pointed at the DM hub rather than the active one. */
export async function dmCall<T>(run: Parameters<typeof hubCallWithToken<T>>[2]): Promise<T> {
  const { hub_url, token } = await dmSession();
  return hubCallWithToken(hub_url, token, run);
}
