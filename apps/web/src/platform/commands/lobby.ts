import type { components } from "@wavvon/sdk";
import { hubCall, hubCallWithToken, HubApiError } from "../http";

export type LobbyStatus = components["schemas"]["LobbyStatus"];

export type LobbyWelcome = components["schemas"]["LobbyWelcome"];

export type SubmitPowResult = components["schemas"]["LobbyPowResult"];

// Active-hub variants (used once the lobby screen is mounted for the
// current session).
export async function getLobbyStatus(): Promise<LobbyStatus> {
  return hubCall((rest) => rest.GET("/lobby/status"));
}

export async function getLobbyWelcome(): Promise<LobbyWelcome> {
  return hubCall((rest) => rest.GET("/lobby/welcome"));
}

export async function submitLobbyPow(powProof: string): Promise<SubmitPowResult> {
  return hubCall((rest) => rest.POST("/lobby/submit-pow", { body: { pow_proof: powProof } }));
}

// Un-activated variant — probes a hub+token pair that isn't necessarily the
// active session yet (join time, or startup restore before a hub has been
// picked as active). Used only to decide whether it's safe to open the
// hub's WebSocket: a lobby-scoped token is rejected by the hub's WS
// handshake, so opening it eagerly would spin the reconnect/reauth loop
// forever. Treats anything other than a confirmed "member" as "don't open
// the socket yet" — the lobby screen's own /lobby/status poll and the
// regular 403 fallback in loadHubData() correct any false positive (e.g. an
// owner on a hub with a PoW gate) on the very next load.
export async function probeSessionScope(hubUrl: string, token: string): Promise<"member" | "lobby"> {
  try {
    const status = await hubCallWithToken(hubUrl, token, (rest) => rest.GET("/lobby/status"));
    return status.status === "member" ? "member" : "lobby";
  } catch (e) {
    // 403 lobby_scope_confined never happens here (this route is
    // lobby-allowed); a 404/network error means no lobby feature at all.
    if (e instanceof HubApiError) return "member";
    return "member";
  }
}

/** True when a hub response body is exactly the lobby-confinement 403. */
export function isLobbyScopeConfined(e: unknown): boolean {
  return e instanceof HubApiError && e.status === 403 && e.message === "lobby_scope_confined";
}
