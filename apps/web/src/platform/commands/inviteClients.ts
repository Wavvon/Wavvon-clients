import type { components } from "@wavvon/sdk";
import type { InviteClientsActions } from "@wavvon/ui";
import { hubCall } from "../http";

type InviteClient = components["schemas"]["InviteClient"];

// "Open with...": the clients an invite offers (hub.settings, `invite.clients`).
export const inviteClientsActions: InviteClientsActions = {
  list: async () => (await hubCall((rest) => rest.GET("/admin/invite-clients"))) as InviteClient[],
  create: async (input) => (await hubCall((rest) => rest.POST("/admin/invite-clients", { body: input }))) as InviteClient,
  update: async (id, input) =>
    (await hubCall((rest) => rest.PATCH("/admin/invite-clients/{id}", { params: { path: { id } }, body: input }))) as InviteClient,
  remove: async (id) => {
    await hubCall((rest) => rest.DELETE("/admin/invite-clients/{id}", { params: { path: { id } } }));
  },
  reorder: async (ids) => (await hubCall((rest) => rest.PUT("/admin/invite-clients/order", { body: { ids } }))) as InviteClient[],
};
