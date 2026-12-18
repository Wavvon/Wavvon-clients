import { invoke } from "@tauri-apps/api/core";
import type { InviteClient, InviteClientsActions } from "@wavvon/ui";

// "Open with...": the clients an invite offers (hub.settings, `invite.clients`).
export const inviteClientsActions: InviteClientsActions = {
  list: () => invoke<InviteClient[]>("invite_clients_list"),
  create: (input) => invoke<InviteClient>("invite_client_create", { input }),
  update: (id, input) => invoke<InviteClient>("invite_client_update", { id, input }),
  remove: (id) => invoke<void>("invite_client_delete", { id }),
  reorder: (ids) => invoke<InviteClient[]>("invite_clients_reorder", { ids }),
};
