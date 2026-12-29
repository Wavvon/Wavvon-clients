import { hubCall } from "../http";
import type { BadgeAward, BadgeCatalogueActions, BadgeDef } from "@wavvon/ui";

export const badgeCatalogueActions: BadgeCatalogueActions = {
  listBadgeDefs: async () => (await hubCall((rest) => rest.GET("/badges/defs"))) as BadgeDef[],
  previewBadgeDef: async (req) =>
    (await hubCall((rest) => rest.POST("/admin/badge-defs/preview", { body: req }))) as Record<string, number>,
  createBadgeDef: async (req) =>
    (await hubCall((rest) => rest.POST("/admin/badge-defs", { body: req }))) as BadgeDef,
  setBadgeDefHidden: async (id, hidden) => {
    await hubCall((rest) => rest.PATCH("/admin/badge-defs/{id}", { params: { path: { id } }, body: { hidden } }));
  },
  deleteBadgeDef: async (id) => {
    await hubCall((rest) => rest.DELETE("/admin/badge-defs/{id}", { params: { path: { id } } }));
  },
  listBadgeAwards: async (id) =>
    (await hubCall((rest) => rest.GET("/admin/badge-defs/{id}/awards", { params: { path: { id } } }))) as BadgeAward[],
  grantBadgeDef: async (id, subjects, level) => {
    await hubCall((rest) => rest.POST("/admin/badge-defs/{id}/grant", { params: { path: { id } }, body: { subjects, level } }));
  },
  revokeBadgeAward: async (id, pubkey) => {
    await hubCall((rest) => rest.DELETE("/admin/badge-defs/{id}/awards/{pubkey}", { params: { path: { id, pubkey } } }));
  },
};
