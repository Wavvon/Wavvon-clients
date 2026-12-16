import { invoke } from "@tauri-apps/api/core";
import { EventStream, type WebSocketCtor } from "@wavvon/sdk";

interface WsInfo {
  hub_url: string;
  token: string;
}

/**
 * A second socket to a hub, for the WebRTC streams that live in this webview
 * (the main one belongs to the shell). It reconnects on its own and asks the
 * shell for the token every time, since the shell is what renews it.
 * The caller closes it.
 */
export function openHubStream(hubId: string): EventStream {
  return new EventStream({
    url: async () => {
      const { hub_url, token } = await invoke<WsInfo>("get_hub_ws_info", { hubId });
      return `${hub_url.replace(/^http/, "ws").replace(/\/+$/, "")}/ws?token=${encodeURIComponent(token)}`;
    },
    reauthenticate: async () => {},
    WebSocket: WebSocket as unknown as WebSocketCtor,
  });
}
