import { hubCall } from "../http";
import type { RoleCategory } from "../../types";

export async function listRoleCategories(): Promise<RoleCategory[]> {
  return (await hubCall((rest) => rest.GET("/role-categories"))) as RoleCategory[];
}

export interface RoleCategoryCreateInput {
  name: string;
  color?: string | null;
  icon?: string | null;
  position?: number;
}

export async function createRoleCategory(input: RoleCategoryCreateInput): Promise<RoleCategory> {
  return (await hubCall((rest) => rest.POST("/role-categories", { body: input }))) as RoleCategory;
}

export interface RoleCategoryUpdateInput {
  name?: string;
  // Explicit `null` clears the field; `undefined` (key omitted) leaves it untouched.
  color?: string | null;
  icon?: string | null;
  position?: number;
}

// Only keys actually present on `updates` (including explicit nulls) are sent —
// an absent key means "don't touch" to the server's tri-state PATCH handling.
export function buildRoleCategoryUpdateBody(updates: RoleCategoryUpdateInput): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  (Object.keys(updates) as (keyof RoleCategoryUpdateInput)[]).forEach((key) => {
    if (updates[key] !== undefined) body[key] = updates[key];
  });
  return body;
}

export async function updateRoleCategory(id: string, updates: RoleCategoryUpdateInput): Promise<RoleCategory> {
  const body = buildRoleCategoryUpdateBody(updates);
  return (await hubCall((rest) =>
    rest.PATCH("/role-categories/{category_id}", { params: { path: { category_id: id } }, body }),
  )) as RoleCategory;
}

export async function deleteRoleCategory(id: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/role-categories/{category_id}", { params: { path: { category_id: id } } }),
  );
}
