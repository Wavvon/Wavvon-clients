import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BadgeDef } from "../../types";
import { useDraftSection } from "../settings/SettingsDraft";
import { CrestMark } from "../users/CrestMark";
import { CrestLevelDialog } from "./CrestLevelDialog";

/** One level as the hub returns it from `GET /crest`, image made absolute. */
export interface OwnCrestLevel {
  level: number;
  name: string;
  kind: "editor" | "image";
  icon?: string | null;
  text?: string | null;
  colors: string[];
  image_url?: string | null;
  alt?: string | null;
}

export interface OwnCrest {
  enabled: boolean;
  hub_name: string;
  badge_id: string | null;
  show_join_button: boolean;
  levels: OwnCrestLevel[];
}

export interface CrestLevelRequest {
  level: number;
  kind: "editor" | "image";
  icon?: string;
  text?: string;
  colors: string[];
  /** A data: URL; omitted on an image level keeps its stored image. */
  image?: string;
  alt?: string;
}

export interface CrestEditorActions {
  get: () => Promise<OwnCrest>;
  save: (crest: { enabled: boolean; badge_id: string | null; show_join_button: boolean; levels: CrestLevelRequest[] }) => Promise<void>;
}

/** A level being edited: `image` is a newly picked file, `imagePreview` what
 *  to show (the new file or the stored one). */
export interface CrestLevelDraft {
  kind: "editor" | "image";
  icon?: string;
  text?: string;
  colors: string[];
  image?: string;
  imagePreview?: string;
  alt?: string;
}

interface State {
  enabled: boolean;
  badgeId: string | null;
  showJoin: boolean;
  levels: Record<number, CrestLevelDraft>;
}

function fromCrest(c: OwnCrest): State {
  const levels: Record<number, CrestLevelDraft> = {};
  for (const l of c.levels) {
    levels[l.level] = {
      kind: l.kind,
      icon: l.icon ?? undefined,
      text: l.text ?? undefined,
      colors: l.colors,
      imagePreview: l.image_url ?? undefined,
      alt: l.alt ?? undefined,
    };
  }
  return { enabled: c.enabled, badgeId: c.badge_id, showJoin: c.show_join_button, levels };
}

interface Props {
  actions: CrestEditorActions;
  /** The badges a crest can follow; only those with levels are offered. */
  listBadges?: () => Promise<BadgeDef[]>;
}

/** Hub settings › Badges › Crest: the mark members of this hub may wear on
 *  other hubs, one look per level of a linked badge (hub-crest.md). */
export function CrestEditor({ actions, listBadges }: Props) {
  const { t } = useTranslation();
  const [crest, setCrest] = useState<OwnCrest | null>(null);
  const [saved, setSaved] = useState<State | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [badges, setBadges] = useState<BadgeDef[]>([]);
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    actions.get().then((c) => {
      setCrest(c);
      setSaved(fromCrest(c));
      setState(fromCrest(c));
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    listBadges?.().then((b) => setBadges(b.filter((x) => x.levels.length > 0))).catch(() => {});
  }, [actions, listBadges]);

  const badge = badges.find((b) => b.id === state?.badgeId);
  const levelNames = useMemo(() => {
    const names: { level: number; name: string }[] = [{ level: 0, name: "" }];
    for (const l of badge?.levels ?? []) if (l.level > 0) names.push({ level: l.level, name: l.name });
    return names;
  }, [badge]);

  useDraftSection(
    "crest-editor",
    !!state && JSON.stringify(state) !== JSON.stringify(saved),
    async () => {
      if (!state) return;
      const allowed = new Set(levelNames.map((l) => l.level));
      const levels: CrestLevelRequest[] = Object.entries(state.levels)
        .map(([k, d]) => ({ level: Number(k), d }))
        .filter(({ level }) => allowed.has(level))
        .map(({ level, d }) =>
          d.kind === "editor"
            ? { level, kind: "editor", icon: d.icon || undefined, text: d.text || undefined, colors: d.colors }
            : { level, kind: "image", colors: [], image: d.image, alt: d.alt },
        );
      await actions.save({ enabled: state.enabled, badge_id: state.badgeId, show_join_button: state.showJoin, levels });
      const fresh = await actions.get();
      setCrest(fresh);
      setSaved(fromCrest(fresh));
      setState(fromCrest(fresh));
    },
    () => setState(saved),
  );

  if (error) return <p className="error-text">{error}</p>;
  if (!state || !crest) return <p className="muted">{t("hub.admin.crest.loading")}</p>;

  const update = (patch: Partial<State>) => setState((s) => (s ? { ...s, ...patch } : s));
  const lookFor = (level: number) => state.levels[level];
  const editingName = levelNames.find((l) => l.level === editing)?.name ?? "";

  return (
    <div className="crest-editor">
      <p className="muted">{t("hub.admin.crest.intro")}</p>
      <label className="checkbox-label">
        <input type="checkbox" checked={state.enabled} onChange={(e) => update({ enabled: e.target.checked })} />
        {t("hub.admin.crest.enabled")}
      </label>

      <label className="settings-label" htmlFor="crest-badge">{t("hub.admin.crest.badge")}</label>
      <select id="crest-badge" value={state.badgeId ?? ""} onChange={(e) => update({ badgeId: e.target.value || null })}>
        <option value="">{t("hub.admin.crest.badge_none")}</option>
        {badges.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>

      <div className="settings-section">
        {levelNames.map(({ level, name }) => {
          const look = lookFor(level);
          return (
            <div key={level} className="settings-row crest-level-row">
              <span className="crest-level-name">{name || t("hub.admin.crest.everyone")}</span>
              {look ? (
                <CrestMark card={false}
                  crest={{
                    hub_url: "", hub_name: crest.hub_name, level, level_name: name, kind: look.kind,
                    icon: look.icon, text: look.text, colors: look.colors, image_url: look.imagePreview, alt: look.alt, verified: true,
                  }}
                />
              ) : (
                <span className="muted">{t(level === 0 ? "hub.admin.crest.required" : "hub.admin.crest.not_drawn")}</span>
              )}
              <button type="button" className="btn-secondary btn-small" onClick={() => setEditing(level)}>{t("hub.admin.crest.edit")}</button>
            </div>
          );
        })}
      </div>

      {editing !== null && (
        <CrestLevelDialog
          level={editing}
          levelName={editingName}
          hubName={crest.hub_name}
          // A new level starts from level 0's drawing; an image stays with the level it was uploaded for.
          initial={lookFor(editing) ?? (lookFor(0)?.kind === "editor" ? lookFor(0) : undefined) ?? { kind: "editor", colors: ["#1e3a8a"] }}
          onDone={(d) => {
            update({ levels: { ...state.levels, [editing]: d } });
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
