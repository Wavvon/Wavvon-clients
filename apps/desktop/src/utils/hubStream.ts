import { invoke } from "@tauri-apps/api/core";
import { EventStream, type WebSocketCtor } from "@wavvon/sdk";

/**
 * A second socket to a hub, or to a visit's, for the WebRTC streams that live in this webview
 * (the main one belongs to the shell). It reconnects on its own and asks the
 * shell for the URL every time: the shell's SDK session renews the token and
 * mints a single-use ticket where the hub offers one.
 * The caller closes it.
 */
export function openHubStream(hubId: string): EventStream {
  return new EventStream({
    url: () => invoke<string>("get_hub_socket_url", { hubId }),
    reauthenticate: async () => {},
    WebSocket: WebSocket as unknown as WebSocketCtor,
  });
}
