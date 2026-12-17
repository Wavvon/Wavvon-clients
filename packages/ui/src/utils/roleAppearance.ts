import type { CSSProperties } from "react";
import type { RoleCategory, RoleInfo } from "../types";

// Canonical validator for hub-supplied role/category colors. Hubs are
// untrusted: a color value that reaches a `background`/style sink unvalidated
// lets a malicious hub smuggle a `url(...)` and beacon the viewer's IP/UA
// when the swatch renders. Only a plain 6-digit hex is ever safe there.
export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function safeRoleColor(color: string | null | undefined): string | null {
  return typeof color === "string" && HEX_RE.test(color) ? color : null;
}

// @everyone and Owner are implicit, structural roles — every member carries
// @everyone, and Owner reads as authority beside the name rather than as a
// labelled tag. The profile card only lists a member's *distinguishing* roles,
// so these are filtered out there (otherwise they'd sit alone under an odd
// "Uncategorized" header). Admin role management still shows them — it edits them.
export const IMPLICIT_ROLE_IDS = ["builtin-owner", "builtin-everyone"];

export function distinguishingRoles<R extends { id: string }>(roles: R[]): R[] {
  return roles.filter((r) => !IMPLICIT_ROLE_IDS.includes(r.id));
}

export interface RoleCategoryGroup<R = RoleInfo> {
  category: RoleCategory | null;
  roles: R[];
}

export interface GroupRolesOptions {
  // Admin management wants every category visible even before it holds any
  // roles; the profile card wants only the categories this user has roles in.
  includeEmptyCategories?: boolean;
}

/** Takes the admin's full roles and a profile's summaries alike. */
export function groupRolesByCategory<R extends { category_id?: string | null }>(
  roles: R[],
  categories: RoleCategory[],
  options: GroupRolesOptions = {},
): RoleCategoryGroup<R>[] {
  const orderedCategories = categories.slice().sort((a, b) => a.position - b.position);
  const byId = new Map(orderedCategories.map((c) => [c.id, c]));
  const bucketed = new Map<string, R[]>();
  const uncategorized: R[] = [];

  for (const role of roles) {
    if (role.category_id && byId.has(role.category_id)) {
      const bucket = bucketed.get(role.category_id);
      if (bucket) bucket.push(role);
      else bucketed.set(role.category_id, [role]);
    } else {
      uncategorized.push(role);
    }
  }

  const groups: RoleCategoryGroup<R>[] = [];
  for (const category of orderedCategories) {
    const bucket = bucketed.get(category.id) ?? [];
    if (bucket.length > 0 || options.includeEmptyCategories) {
      groups.push({ category, roles: bucket });
    }
  }
  if (uncategorized.length > 0) {
    groups.push({ category: null, roles: uncategorized });
  }
  return groups;
}

// Exposes a role/category color as a CSS custom property so callers can tint
// borders and text via `color-mix()` against the theme's own foreground —
// blending with `var(--text)`/`var(--border)` rather than the raw hex keeps
// contrast readable in both light and dark themes.
export function roleTintStyle(color: string | null | undefined): CSSProperties | undefined {
  const safe = safeRoleColor(color);
  if (!safe) return undefined;
  return { "--role-color": safe } as CSSProperties;
}

// Member name colors reuse the exact same sanitize + --role-color custom-
// property mechanism as role tints (paired with the `.name-colored` CSS
// class) — kept as its own name since the two are visually distinct features
// that happen to share styling machinery.
export const nameColorStyle = roleTintStyle;
