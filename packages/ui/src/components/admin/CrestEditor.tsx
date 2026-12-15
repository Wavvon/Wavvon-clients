import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BadgeDef } from "../../types";
import { useDraftSection } from "../settings/SettingsDraft";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { CrestMark } from "../users/CrestMark";
import { CrestLevelEditor } from "./CrestLevelEditor";
import { thresholdText } from "./peopleFormat";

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

const missing = (d: CrestLevelDraft) => (d.kind === "editor" ? !d.icon && !d.text : !d.imagePreview || !d.alt?.trim());

interface Props {
  actions: CrestEditorActions;
  /** The badges of the catalogue; those with levels can carry the crest's. */
  badges: BadgeDef[];
}

interface LevelRow {
  level: number;
  title: string;
  desc: string;
  /** The badge level's own name, for the preview. */
  name: string;
}

/** The Stemma section of Badge e stemma: whether the hub gives a crest, the
 *  badge its levels come from, and each level's look edited under its row
 *  (hub-crest.md, superseded in part by decisions.md "Settings A2"). */
export function CrestEditor({ actions, badges }: Props) {
  const { t } = useTranslation();
  const [crest, setCrest] = useState<OwnCrest | null>(null);
  const [saved, setSaved] = useState<State | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    actions.get().then((c) => {
      setCrest(c);
      setSaved(fromCrest(c));
      setState(fromCrest(c));
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [actions]);

  const withLevels = badges.filter((b) => b.levels.length > 0);
  const badge = withLevels.find((b) => b.id === state?.badgeId);
  const badgeLevels = (badge?.levels ?? []).filter((l) => l.level > 0).sort((a, b) => a.level - b.level);
  // Level 0 is whoever holds no level of the badge. When the badge's first
  // level is reached from the start nobody stays there, so it is not shown and
  // takes the first level's look, which the hub still requires.
  const zeroFollowsFirst = badgeLevels.length > 0 && badgeLevels[0].threshold <= 0;
  const rows: LevelRow[] = [
    ...(zeroFollowsFirst ? [] : [{
      level: 0,
      title: badge ? t("hub.admin.people.crest.level_zero") : t("hub.admin.people.crest.level_single"),
      desc: badge ? t("hub.admin.people.crest.level_zero_desc") : t("hub.admin.people.crest.level_single_desc"),
      name: "",
    }]),
    ...badgeLevels.map((l) => ({
      level: l.level,
      title: t("hub.admin.people.crest.level", { n: l.level }),
      desc: thresholdText(t, badge!.rule, l.threshold),
      name: l.name,
    })),
  ];

  useDraftSection(
    "crest-editor",
    !!state && JSON.stringify(state) !== JSON.stringify(saved),
    async () => {
      if (!state) return;
      const allowed = new Set([0, ...rows.map((r) => r.level)]);
      const looks: Record<number, CrestLevelDraft> = { ...state.levels };
      if (zeroFollowsFirst && looks[badgeLevels[0].level]) looks[0] = looks[badgeLevels[0].level];
      const bad = Object.entries(looks).find(([k, d]) => allowed.has(Number(k)) && missing(d));
      if (bad) throw new Error(t("hub.admin.people.crest.incomplete", { level: rows.find((r) => r.level === Number(bad[0]))?.title ?? bad[0] }));
      if (state.enabled && !looks[0]) throw new Error(t("hub.admin.people.crest.needs_first", { level: rows[0]?.title ?? "" }));
      const levels: CrestLevelRequest[] = Object.entries(looks)
        .map(([k, d]) => ({ level: Number(k), d }))
        .filter(({ level }) => allowed.has(level))
        .map(({ level, d }) =>
          d.kind === "editor"
            ? { level, kind: "editor", icon: d.icon || undefined, text: d.text || undefined, colors: d.colors.length ? d.colors : ["#1e3a8a"] }
            : { level, kind: "image", colors: [], image: d.image, alt: d.alt },
        );
      await actions.save({ enabled: state.enabled, badge_id: state.badgeId, show_join_button: state.showJoin, levels });
      const fresh = await actions.get();
      setCrest(fresh);
      setSaved(fromCrest(fresh));
      setState(fromCrest(fresh));
      setEditing(null);
    },
    () => {
      setState(saved);
      setEditing(null);
    },
  );

  const update = (patch: Partial<State>) => setState((s) => (s ? { ...s, ...patch } : s));

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("hub.admin.people.crest.title")}</h2>
      {error && <p className="error-text">{error}</p>}
      {!error && (!state || !crest) && <p className="muted">{t("hub.admin.crest.loading")}</p>}
      {state && crest && (
        <SettingsCard>
          <SettingsListRow title={t("hub.admin.people.crest.enabled")} description={t("hub.admin.people.crest.enabled_desc")}>
            <Switch label={t("hub.admin.people.crest.enabled")} checked={state.enabled} onChange={(v) => update({ enabled: v })} />
          </SettingsListRow>
          <SettingsListRow
            className={state.enabled ? undefined : "pp-crest-off"}
            title={t("hub.admin.people.crest.badge")}
            description={state.enabled ? t("hub.admin.people.crest.badge_desc") : t("hub.admin.people.crest.off_reason")}
          >
            <select aria-label={t("hub.admin.people.crest.badge")} disabled={!state.enabled} value={state.badgeId ?? ""} onChange={(e) => update({ badgeId: e.target.value || null })}>
              <option value="">{t("hub.admin.people.crest.badge_none")}</option>
              {withLevels.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </SettingsListRow>
          {rows.map((r) => {
            const look = state.levels[r.level];
            const open = editing === r.level;
            const startLook: CrestLevelDraft = look
              ?? (state.levels[0]?.kind === "editor" ? state.levels[0] : undefined)
              ?? { kind: "editor", colors: ["#1e3a8a"] };
            return (
              <SettingsListRow
                key={r.level}
                className={`pp-crest-row${state.enabled ? "" : " pp-crest-off"}`}
                lead={look ? (
                  <CrestMark card={false} crest={{
                    hub_url: "", hub_name: crest.hub_name, level: r.level, level_name: r.name, kind: look.kind,
                    icon: look.icon, text: look.text, colors: look.colors, image_url: look.imagePreview, alt: look.alt, verified: true,
                  }} />
                ) : (
                  <span className="pp-crest-empty" aria-hidden="true" />
                )}
                title={r.title}
                description={look ? r.desc : (
                  <>{r.desc}<br />{t(r.level === 0 ? "hub.admin.crest.required" : "hub.admin.crest.not_drawn")}</>
                )}
                extra={open ? (
                  <CrestLevelEditor
                    level={r.level}
                    levelName={r.name}
                    hubName={crest.hub_name}
                    value={startLook}
                    onChange={(d) => update({ levels: { ...state.levels, [r.level]: d } })}
                  />
                ) : undefined}
              >
                <button type="button" className="btn-small" aria-expanded={open} disabled={!state.enabled} onClick={() => setEditing(open ? null : r.level)}>
                  {t(open ? "hub.admin.people.close" : "hub.admin.people.edit")}
                </button>
              </SettingsListRow>
            );
          })}
        </SettingsCard>
      )}
    </div>
  );
}
