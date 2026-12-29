import { findTreeNode, type TreeNode } from "@wavvon/core";

// nested-channels-ux.md §2.2: cap the per-level indent so deep trees don't
// eat the whole sidebar width, and let categories past DRILL_DEPTH be
// "drilled into" (re-rooted) instead of indented further.
export const INDENT_CAP = 5;
export const STEP = 12;
export const DRILL_DEPTH = 4;

export interface IndentInfo {
  paddingLeft: number;
  overflow: boolean;
}

export function computeIndent(depth: number): IndentInfo {
  return { paddingLeft: Math.min(depth, INDENT_CAP) * STEP, overflow: depth > INDENT_CAP };
}

export interface DrillInScope {
  roots: TreeNode[];
  depthOffset: number;
}

/**
 * Resolves what the sidebar should render given the current drill-in
 * focus: either the whole tree (depthOffset 0) or, once focused, just the
 * focused category's children re-based to indent 0. Falls back to the
 * whole tree if the focused id no longer exists (deleted while drilled
 * in) — the caller also clears `focusedSubtreeId` in that case.
 */
export function resolveDrillInScope(tree: TreeNode[], focusedSubtreeId: string | null): DrillInScope {
  if (!focusedSubtreeId) return { roots: tree, depthOffset: 0 };
  const focusedRoot = findTreeNode(tree, focusedSubtreeId);
  if (!focusedRoot) return { roots: tree, depthOffset: 0 };
  return { roots: focusedRoot.children, depthOffset: focusedRoot.depth + 1 };
}

export type DragIntent = "before" | "after" | "nest";

/** Edge-zone ratio (nested-channels-ux.md drag&drop fix): dropping in the
 * top/bottom EDGE_ZONE_RATIO of an item reorders as a sibling; only the
 * middle band on a category nests — a non-category item never nests. */
const EDGE_ZONE_RATIO = 0.3;

export interface DragRect {
  top: number;
  height: number;
}

/**
 * Resolves what a drop over `overRect` means, given the dragged item's
 * current rect. Shared by the sidebar's nest-highlight (handleDragOver) and
 * the drag-end reparent/reorder decision so both use the same rule — fixes
 * the root-level reorder bug where dropping anywhere on a category always
 * nested, with no way to reorder siblings around it.
 */
export function computeDragIntent(
  activeRect: DragRect | null,
  overRect: DragRect,
  overIsCategory: boolean,
): DragIntent {
  if (!activeRect || overRect.height <= 0) return "before";
  const activeCenter = activeRect.top + activeRect.height / 2;
  const relative = (activeCenter - overRect.top) / overRect.height;

  if (!overIsCategory) return relative < 0.5 ? "before" : "after";
  if (relative < EDGE_ZONE_RATIO) return "before";
  if (relative > 1 - EDGE_ZONE_RATIO) return "after";
  return "nest";
}
