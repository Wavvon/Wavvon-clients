import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDraftSection } from "../SettingsDraft";
import { Switch } from "../Switch";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";

export interface HubVisibilityActions {
  /** The hub's flag is "hidden from the widget"; the switch below is its opposite.
   *  null = the hub does not offer it, or there is no session with it right now. */
  loadWidgetHidden?: (hubId: string) => Promise<boolean | null>;
  saveWidgetHidden?: (hubId: string, value: boolean) => Promise<void>;
}

const safe = (p: PromiseLike<boolean | null> | undefined) => Promise.resolve(p ?? null).catch(() => null);

/** "In ogni hub": per joined hub, whether the online widget lists you. */
export function HubVisibilityCard({ hubs, actions }: { hubs: { id: string; name: string }[]; actions: HubVisibilityActions }) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState<Record<string, boolean | null>>({});
  const [edits, setEdits] = useState<Record<string, boolean>>({});

  async function load() {
    const hidden = await Promise.all(hubs.map((h) => safe(actions.loadWidgetHidden?.(h.id))));
    setSaved(Object.fromEntries(hubs.map((h, i) => [h.id, hidden[i] === null ? null : !hidden[i]])));
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hubs.map((h) => h.id).join(",")]);

  const changes = Object.entries(edits).filter(([id, v]) => v !== saved[id]);

  async function save() {
    let failure: unknown = null;
    const left: Record<string, boolean> = {};
    for (const [id, v] of changes) {
      try {
        await actions.saveWidgetHidden?.(id, !v);
      } catch (e) {
        failure ??= e;
        left[id] = v;
      }
    }
    setEdits(left);
    await load();
    if (failure !== null) throw failure;
  }

  useDraftSection("hub-visibility", changes.length, save, () => setEdits({}));

  const widgetSwitch = (id: string, label: string) => (
    <Switch label={label} checked={edits[id] ?? saved[id] ?? false} disabled={saved[id] == null} onChange={(v) => setEdits((e) => ({ ...e, [id]: v }))} />
  );
  const widget = t("settings.privacy.page.col_widget");

  // One hub (always so in the hub build): a plain row about that hub, no table.
  if (hubs.length === 1) {
    return (
      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.privacy.page.on_hub", { hub: hubs[0].name })}</h2>
        <SettingsCard>
          <SettingsListRow title={widget} description={t("settings.privacy.page.widget_desc")}>
            {widgetSwitch(hubs[0].id, widget)}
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
          <span>{widget}</span>
        </div>
        {hubs.map((h) => (
          <div key={h.id} className="vs-row">
            <div className="vs-row-text"><span className="vs-row-title">{h.name}</span></div>
            <div className="vs-row-control st-actions">
              <span className="st-switch-cell">{widgetSwitch(h.id, `${h.name}: ${widget}`)}</span>
            </div>
          </div>
        ))}
      </SettingsCard>
    </div>
  );
}
