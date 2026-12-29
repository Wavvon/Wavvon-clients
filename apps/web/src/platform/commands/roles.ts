import { hubCall } from "../http";
import type { RoleInfo } from "../../types";

export async function listRoles(): Promise<RoleInfo[]> {
  return (await hubCall((rest) => rest.GET("/roles"))) as RoleInfo[];
}

export interface RoleCreateInput {
  name: string;
  permissions: string[];
  priority: number;
  display_separately?: boolean;
  color?: string | null;
  icon?: string | null;
  category_id?: string | null;
  talk_power?: number;
}

export async function createRole(input: RoleCreateInput): Promise<RoleInfo> {
  return (await hubCall((rest) => rest.POST("/roles", { body: input }))) as RoleInfo;
}

export interface RoleUpdateInput {
  name?: string;
  permissions?: string[];
  priority?: number;
  display_separately?: boolean;
  // Explicit `null` clears the field; `undefined` (key omitted) leaves it untouched.
  color?: string | null;
  icon?: string | null;
  category_id?: string | null;
  mentionable?: boolean;
  talk_power?: number;
}

// Only keys actually present on `updates` (including explicit nulls) are sent —
// an absent key means "don't touch" to the server's tri-state PATCH handling.
export function buildRoleUpdateBody(updates: RoleUpdateInput): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  (Object.keys(updates) as (keyof RoleUpdateInput)[]).forEach((key) => {
    if (updates[key] !== undefined) body[key] = updates[key];
  });
  return body;
}

export async function updateRole(roleId: string, updates: RoleUpdateInput): Promise<RoleInfo> {
  const body = buildRoleUpdateBody(updates);
  return (await hubCall((rest) =>
    rest.PATCH("/roles/{role_id}", { params: { path: { role_id: roleId } }, body }),
  )) as RoleInfo;
}

export async function reorderRoles(roleIdsHighestFirst: string[]): Promise<RoleInfo[]> {
  return (await hubCall((rest) =>
    rest.PUT("/roles/order", { body: { role_ids: roleIdsHighestFirst } }),
  )) as RoleInfo[];
}

export async function deleteRole(roleId: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/roles/{role_id}", { params: { path: { role_id: roleId } } }));
}

// --- Per-user role assignment (matches hub PUT/DELETE
// /users/{public_key}/roles/{role_id}; requires manage_roles) ---

export async function listUserRoles(publicKey: string): Promise<RoleInfo[]> {
  return (await hubCall((rest) =>
    rest.GET("/users/{pubkey}/roles", { params: { path: { pubkey: publicKey } } }),
  )) as RoleInfo[];
}

export async function assignRoleToUser(publicKey: string, roleId: string): Promise<void> {
  await hubCall((rest) =>
    rest.PUT("/users/{pubkey}/roles/{role_id}", { params: { path: { pubkey: publicKey, role_id: roleId } } }),
  );
}

export async function removeRoleFromUser(publicKey: string, roleId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/users/{pubkey}/roles/{role_id}", { params: { path: { pubkey: publicKey, role_id: roleId } } }),
  );
}
