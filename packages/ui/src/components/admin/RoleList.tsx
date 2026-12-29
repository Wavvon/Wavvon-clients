import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  DndContext,
  DragOverlay,
  closestCenter,
  pointerWithin,
  useDroppable,
  type CollisionDetection,
  type DragOverEvent,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import type { RoleCategory, RoleInfo } from "../../types";
import { groupRolesByCategory, safeRoleColor } from "../../utils/roleAppearance";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { movableRoles, placeBeside, reorderWithinGroup } from "./RoleOrderEditor";
import { roleName } from "./peopleFormat";
import { RoleListItem } from "./RoleListItem";
import { RoleGroupEditor } from "./RoleGroupEditor";
import type { RoleCategoryUpdate } from "./RolesSection";

interface Props {
  /** With the draft applied. */
  roles: RoleInfo[];
  categories: RoleCategory[];
  /** The draft order of the movable roles, highest first, or null. */
  order: string[] | null;
  memberCount: (role: RoleInfo) => number | null;
  /** The permissions this hub offers, for "tutti i permessi". */
  allPermissions: string[];
  onOpen: (roleId: string) => void;
  /** Opens a role on its members; absent when the page cannot show them. */
  onOpenMembers?: (roleId: string) => void;
  onNew: () => void;
  reorder?: { myMaxPriority: number; everyoneMovable: boolean; onReorder: (idsHighestFirst: string[]) => void };
  /** Present on a hub with role categories. */
  groups?: {
    onEdit: (id: string, patch: RoleCategoryUpdate) => void;
    onCreate: (name: string) => Promise<void>;
    onDelete: (category: RoleCategory) => void;
    /** Puts a role in a group, or in none. */
    onMove: (roleId: string, categoryId: string | null) => void;
  };
}

const NO_GROUP = "group:none";
const groupKey = (c: RoleCategory | null) => (c ? `group:${c.id}` : NO_GROUP);

/** What the pointer is on; between two rows, or from the keyboard, the nearest one. */
const underPointer: CollisionDetection = (args) => {
  // Away from the part of the list on screen a drop changes nothing: rows
  // scrolled out of sight are still there for the pointer to hit.
  const at = args.pointerCoordinates;
  const page = document.querySelector(".settings-content")?.getBoundingClientRect();
  if (at && page && (at.x < page.left || at.x > page.right || at.y < page.top || at.y > page.bottom)) return [];
  const hit = pointerWithin(args);
  return hit.length ? hit : closestCenter(args);
};

/** A group of the list. It takes a drop itself only when it has no row to drop on. */
function GroupBox({ id, takesDrop, over, children }: { id: string; takesDrop: boolean; over: boolean; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id, disabled: !takesDrop });
  return <div ref={setNodeRef} className={`vs-group pp-role-drop${over ? " over" : ""}`}>{children}</div>;
}

/** H-Ruoli: roles in their groups, highest first, dragged to reorder. */
export function RoleList({ roles, categories, order, memberCount, allPermissions, onOpen, onOpenMembers, onNew, reorder, groups }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [newGroup, setNewGroup] = useState<string | null>(null);
  const [overGroup, setOverGroup] = useState<string | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  // While a role is held, Escape puts it back and nothing else: without this it
  // also closed the settings underneath.
  useCloseOnEscape(() => {}, held !== null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const everyoneMovable = !!reorder?.everyoneMovable;
  const movable = reorder ? movableRoles(roles, reorder.myMaxPriority, everyoneMovable) : [];
  const orderIds = order ?? movable.map((r) => r.id);
  const rank = new Map(orderIds.map((id, i) => [id, i]));
  const byOrder = (a: RoleInfo, b: RoleInfo) => {
    // A role the viewer cannot move sits above the ones they can, except
    // @everyone, which is always the lowest when it cannot move.
    const pos = (r: RoleInfo) => rank.get(r.id) ?? (r.id === "builtin-everyone" ? Infinity : undefined);
    const ra = pos(a);
    const rb = pos(b);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return 1;
    if (rb !== undefined) return -1;
    return b.priority - a.priority;
  };
  const sorted = roles.filter((r) => r.id !== "builtin-owner").sort(byOrder);
  const needle = query.trim().toLowerCase();
  const matches = (r: RoleInfo) => !needle || r.name.toLowerCase().includes(needle);
  // @everyone can have no group (the hub refuses one), so it is always under "No group".
  const grouped = groupRolesByCategory(sorted.filter(matches), categories, { includeEmptyCategories: !needle && !!groups });
  const movableIds = new Set(movable.map((r) => r.id));
  const sortedCats = categories.slice().sort((a, b) => a.position - b.position);

  const groupOf = (id: string) => grouped.find((g) => groupKey(g.category) === id || g.roles.some((r) => r.id === id));

  /** The other group a drag is over, when it can take that role. */
  function otherGroup(e: DragOverEvent) {
    if (!groups || !e.over || e.active.id === "builtin-everyone") return null;
    const to = groupOf(String(e.over.id));
    return to && to !== groupOf(String(e.active.id)) ? to : null;
  }

  // After the key that ended the drag has reached everyone listening for it.
  const release = () => { setOverGroup(null); setTimeout(() => setHeld(null)); };

  function onDragEnd(e: DragEndEvent) {
    release();
    if (!reorder || !e.over || e.active.id === e.over.id) return;
    const active = String(e.active.id);
    const over = String(e.over.id);
    const from = groupOf(active);
    const to = otherGroup(e);
    if (to) {
      groups?.onMove(active, to.category?.id ?? null);
      const dragged = e.active.rect.current.translated;
      const after = !!dragged && dragged.top + dragged.height / 2 > e.over.rect.top + e.over.rect.height / 2;
      const next = placeBeside(orderIds, active, over, after);
      if (next) reorder.onReorder(next);
      return;
    }
    const groupIds = orderIds.filter((id) => from?.roles.some((r) => r.id === id));
    const next = reorderWithinGroup(orderIds, groupIds, active, over);
    if (next) reorder.onReorder(next);
  }

  const heldRole = roles.find((r) => r.id === held);

  function move(c: RoleCategory, by: -1 | 1) {
    const i = sortedCats.findIndex((x) => x.id === c.id);
    const other = sortedCats[i + by];
    if (!other || !groups) return;
    groups.onEdit(c.id, { position: other.position });
    groups.onEdit(other.id, { position: c.position });
  }

  async function addGroup() {
    const name = newGroup?.trim();
    if (!name || !groups) return;
    await groups.onCreate(name);
    setNewGroup(null);
  }

  return (
    <>
      <div className="vs-group">
        <div className="pp-toolbar">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("hub.admin.people.roles.search")}
            aria-label={t("hub.admin.people.roles.search")}
          />
          <button type="button" className="btn-primary btn-small" onClick={onNew}>{t("hub.admin.people.roles.new")}</button>
        </div>
        {grouped.length === 0 && <p className="muted">{t("hub.admin.roles.no_match")}</p>}
      </div>

      <DndContext sensors={sensors} collisionDetection={underPointer}
        onDragStart={(e) => setHeld(String(e.active.id))}
        onDragOver={(e) => { const to = otherGroup(e); setOverGroup(to ? groupKey(to.category) : null); }}
        onDragCancel={release}
        onDragEnd={onDragEnd}
      >
        {grouped.map((g) => {
          const c = g.category;
          const ids = g.roles.filter((r) => movableIds.has(r.id)).map((r) => r.id);
          const index = c ? sortedCats.findIndex((x) => x.id === c.id) : -1;
          return (
            <GroupBox key={c?.id ?? "none"} id={groupKey(c)} takesDrop={ids.length === 0} over={overGroup === groupKey(c)}>
              <div className="pp-group-head">
                <h2 className="vs-group-title">
                  {c?.icon ? `${c.icon} ` : ""}{c?.name ?? t("hub.admin.people.roles.no_group")}
                </h2>
                {c && groups && (
                  <button type="button" className="st-link" aria-expanded={editing === c.id} onClick={() => setEditing(editing === c.id ? null : c.id)}>
                    {t("hub.admin.people.roles.rename_group")}
                  </button>
                )}
              </div>
              {c && groups && editing === c.id && (
                <RoleGroupEditor
                  category={c}
                  canUp={index > 0}
                  canDown={index < sortedCats.length - 1}
                  onEdit={(patch) => groups.onEdit(c.id, patch)}
                  onMove={(by) => move(c, by)}
                  onDelete={() => groups.onDelete(c)}
                  onDone={() => setEditing(null)}
                />
              )}
              {g.roles.length > 0 ? (
                <SettingsCard>
                  <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                    {g.roles.map((r) => (
                      <RoleListItem
                        key={r.id}
                        role={r}
                        sortable={movableIds.has(r.id)}
                        members={memberCount(r)}
                        allPermissions={allPermissions.length > 0 && allPermissions.every((p) => r.permissions.includes(p))}
                        onOpen={() => onOpen(r.id)}
                        onOpenMembers={onOpenMembers && r.id !== "builtin-everyone" ? () => onOpenMembers(r.id) : undefined}
                      />
                    ))}
                  </SortableContext>
                </SettingsCard>
              ) : (
                <p className="muted">{t("hub.admin.people.roles.group_empty")}</p>
              )}
            </GroupBox>
          );
        })}
        {/* On the body: inside the settings, whose own box is the reference for
            fixed positions, it would sit away from the pointer. */}
        {createPortal(
          <DragOverlay dropAnimation={null} zIndex={9200}>
            {heldRole && (
              <div className="pp-role-held">
                <span className="roles-row-handle" aria-hidden="true">⠿</span>
                <span className="pp-dot" aria-hidden="true" style={{ background: safeRoleColor(heldRole.color) ?? "var(--text-faint)" }} />
                {heldRole.icon ? `${heldRole.icon} ` : ""}{roleName(heldRole)}
              </div>
            )}
          </DragOverlay>,
          document.body,
        )}
      </DndContext>

      {groups && (
        <div className="vs-group">
          {newGroup === null ? (
            <button type="button" className="st-link" onClick={() => setNewGroup("")}>{t("hub.admin.people.roles.new_group")}</button>
          ) : (
            <div className="pp-toolbar">
              <input
                type="text"
                autoFocus
                value={newGroup}
                onChange={(e) => setNewGroup(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void addGroup();
                  if (e.key === "Escape") { e.stopPropagation(); setNewGroup(null); }
                }}
                placeholder={t("hub.admin.people.roles.new_group_name")}
                aria-label={t("hub.admin.people.roles.new_group_name")}
              />
              <button type="button" className="btn-small" disabled={!newGroup.trim()} onClick={() => void addGroup()}>{t("hub.admin.people.add")}</button>
              <button type="button" className="btn-small" onClick={() => setNewGroup(null)}>{t("hub.admin.crest.cancel")}</button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
