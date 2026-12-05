import { useTranslation } from "react-i18next";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, useSortable, arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { FavoriteHub, Hub } from "../../types";
import { EyeIcon } from "./EyeIcon";

interface Props {
  label: string;
  hubs: Hub[];
  favorites: FavoriteHub[];
  show: boolean;
  onChange: (favorites: FavoriteHub[], show: boolean) => void;
  clean: boolean;
}

const asFavorite = (h: Hub): FavoriteHub => ({ url: h.hub_url, name: h.hub_name, icon: h.hub_icon });

function HubChip({ hub, visible, sortable, clean, onToggle }: {
  hub: FavoriteHub;
  visible: boolean;
  sortable: boolean;
  clean: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: hub.url, disabled: !sortable });
  const label = visible ? t("settings.account.certifications.hide") : t("settings.account.certifications.show");
  return (
    <span
      ref={setNodeRef}
      className={`pc-hub${visible ? "" : " hidden"}${sortable && !clean ? " draggable" : ""}`}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.6 : 1 }}
      {...(sortable && !clean ? { ...attributes, role: "group", ...listeners } : {})}
    >
      {hub.icon ? (
        <img src={hub.icon} alt="" className="pc-hub-icon" />
      ) : (
        <span className="pc-hub-icon" aria-hidden="true">{(hub.name || "?").charAt(0).toUpperCase()}</span>
      )}
      {hub.name || hub.url}
      {!clean && (
        <button
          type="button"
          className="pc-eye"
          aria-pressed={visible}
          aria-label={label}
          title={label}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onToggle}
        >
          <EyeIcon off={!visible} />
        </button>
      )}
    </span>
  );
}

/** Joined hubs as chips: an eye shows or hides each one, dragging reorders the shown ones. */
export function ProfileHubs({ label, hubs, favorites, show, onChange, clean }: Props) {
  const { t } = useTranslation();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const shown = show ? favorites : [];
  const hiddenHubs = hubs.filter((h) => !shown.some((f) => f.url === h.hub_url)).map(asFavorite);

  function toggle(hub: FavoriteHub) {
    if (shown.some((f) => f.url === hub.url)) {
      const next = shown.filter((f) => f.url !== hub.url);
      onChange(next, next.length > 0);
    } else {
      onChange([...shown, hub], true);
    }
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = shown.findIndex((f) => f.url === active.id);
    const to = shown.findIndex((f) => f.url === over.id);
    if (from >= 0 && to >= 0) onChange(arrayMove(shown, from, to), true);
  }

  if (clean && shown.length === 0) return null;
  return (
    <div className="pc-block">
      <span className="pc-label">{label}</span>
      <div className="pc-chips">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={shown.map((f) => f.url)} strategy={rectSortingStrategy}>
            {shown.map((f) => (
              <HubChip key={f.url} hub={f} visible sortable clean={clean} onToggle={() => toggle(f)} />
            ))}
          </SortableContext>
        </DndContext>
        {!clean && hiddenHubs.map((h) => (
          <HubChip key={h.url} hub={h} visible={false} sortable={false} clean={false} onToggle={() => toggle(h)} />
        ))}
        {!clean && shown.length > 1 && <span className="muted pc-hint">{t("settings.profile.card.drag_hint")}</span>}
      </div>
    </div>
  );
}
