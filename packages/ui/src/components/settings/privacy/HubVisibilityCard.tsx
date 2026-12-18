import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDraftSection } from "../SettingsDraft";
import { Switch } from "../Switch";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";

export interface HubVisibilityActions {
  /** null = the hub does not offer it, or there is no session with it right now. */
  loadFindableByAllies?: (hubId: string) => Promise<boolean | null>;
  saveFindableByAllies?: (hubId: string, value: boolean) => Promise<void>;
  /** The hub's flag is "hidden from the widget"; the switch below is its opposite. */
  loadWidgetHidden?: (hubId: string) => Promise<boolean | null>;
  saveWidgetHidden?: (hubId: string, value: boolean) => Promise<void>;
}

interface Row {
  findable: boolean | null;
  widgetShown: boolean | null;
}

const safe = (p: PromiseLike<boolean | null> | undefined) => Promise.resolve(p ?? null).catch(() => null);

/** "In ogni hub": per joined hub, whether allied hubs may find you and whether the online widget lists you. */
export function HubVisibilityCard({ hubs, actions }: { hubs: { id: string; name: string }[]; actions: HubVisibilityActions }) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState<Record<string, Row>>({});
  const [edits, setEdits] = useState<Record<string, Partial<Row>>>({});

  async function load() {
    const next: Record<string, Row> = {};
    await Promise.all(hubs.map(async (h) => {
      const [findable, hidden] = await Promise.all([
        safe(actions.loadFindableByAllies?.(h.id)),
        safe(actions.loadWidgetHidden?.(h.id)),
      ]);
      next[h.id] = { findable, widgetShown: hidden === null ? null : !hidden };
    }));
    setSaved(next);
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hubs.map((h) => h.id).join(",")]);

  const value = (id: string, k: keyof Row) => (edits[id]?.[k] !== undefined ? edits[id]![k]! : saved[id]?.[k] ?? false);
  const changes = Object.entries(edits).flatMap(([id, e]) =>
    (Object.keys(e) as (keyof Row)[]).filter((k) => e[k] !== saved[id]?.[k]).map((k) => [id, k] as const));

  async function save() {
    let failure: unknown = null;
    const left: Record<string, Partial<Row>> = {};
    for (const [id, k] of changes) {
      const v = edits[id]![k] as boolean;
      try {
        if (k === "findable") await actions.saveFindableByAllies?.(id, v);
        else await actions.saveWidgetHidden?.(id, !v);
      } catch (e) {
        failure ??= e;
        left[id] = { ...left[id], [k]: v };
      }
    }
    setEdits(left);
    await load();
    if (failure !== null) throw failure;
  }

  useDraftSection("hub-visibility", changes.length, save, () => setEdits({}));

  const patch = (id: string, p: Partial<Row>) => setEdits((e) => ({ ...e, [id]: { ...e[id], ...p } }));

  // One hub (always so in the hub build): two plain rows about that hub, no table.
  if (hubs.length === 1) {
    const h = hubs[0];
    return (
      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.privacy.page.on_hub", { hub: h.name })}</h2>
        <SettingsCard>
          <SettingsListRow title={t("settings.privacy.page.col_allies")} description={t("settings.privacy.page.allies_desc")}>
            <Switch label={t("settings.privacy.page.col_allies")} checked={value(h.id, "findable")} disabled={saved[h.id]?.findable == null} onChange={(v) => patch(h.id, { findable: v })} />
          </SettingsListRow>
          <SettingsListRow title={t("settings.privacy.page.col_widget")} description={t("settings.privacy.page.widget_desc")}>
            <Switch label={t("settings.privacy.page.col_widget")} checked={value(h.id, "widgetShown")} disabled={saved[h.id]?.widgetShown == null} onChange={(v) => patch(h.id, { widgetShown: v })} />
          </SettingsListRow>
        </SettingsCard>
      </div>
    );
  }

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("settings.privacy.page.every_hub")}</h2>
      <SettingsCard>
        <div className="st-table-head" aria-hidden="true">
          <span>{t("settings.privacy.page.col_allies")}</span>
          <span>{t("settings.privacy.page.col_widget")}</span>
        </div>
        {hubs.map((h) => (
          <div key={h.id} className="vs-row">
            <div className="vs-row-text"><span className="vs-row-title">{h.name}</span></div>
            <div className="vs-row-control st-actions">
              <span className="st-switch-cell">
                <Switch
                  label={`${h.name}: ${t("settings.privacy.page.col_allies")}`}
                  checked={value(h.id, "findable")}
                  disabled={saved[h.id]?.findable == null}
                  onChange={(v) => patch(h.id, { findable: v })}
                />
              </span>
              <span className="st-switch-cell">
                <Switch
                  label={`${h.name}: ${t("settings.privacy.page.col_widget")}`}
                  checked={value(h.id, "widgetShown")}
                  disabled={saved[h.id]?.widgetShown == null}
                  onChange={(v) => patch(h.id, { widgetShown: v })}
                />
              </span>
            </div>
          </div>
        ))}
      </SettingsCard>
    </div>
  );
}
