import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { HubThemeActions, HubThemeEntry } from "../../themes/hubTheme";
import { exportTheme, downloadTheme, loadTheme, type ThemePackage } from "../../themes/theme";
import { deviceThemeStore, type ThemeStore } from "../../themes/themeStore";
import { useConfirm } from "../ConfirmDialog";
import { NewThemeDialog, type OwnTheme } from "../theme-editor/NewThemeDialog";
import { ThemeEditor, type ThemeSeed } from "../theme-editor/ThemeEditor";
import { builtinColors, manifestColors, ThemeTiles, type TileTheme } from "../settings/appearance/ThemeTiles";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

interface Props {
  actions: HubThemeActions;
  /** The user's own themes, which "Un tuo tema" offers. */
  store?: ThemeStore;
}

type Session = { kind: "new" } | { kind: "edit"; seed: ThemeSeed };

const message = (e: unknown) => (errorText(e));

/** The hub's collection of themes as tiles, one in use, each editable in the same editor as the user's own. */
export function HubThemesCard({ actions, store = deviceThemeStore }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [entries, setEntries] = useState<HubThemeEntry[] | null>(null);
  const [packages, setPackages] = useState<Record<string, ThemePackage>>({});
  const [own, setOwn] = useState<OwnTheme[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(new Map<string, ThemePackage>());

  const refresh = useCallback(async () => {
    const list = await actions.list();
    setEntries(list);
    await Promise.all(list.map(async (e) => {
      const key = `${e.id}:${e.sha256}`;
      if (loaded.current.has(key)) return;
      try {
        loaded.current.set(key, loadTheme(await actions.fetchPackage(e.id)));
      } catch {
        return;
      }
    }));
    setPackages(Object.fromEntries(list.flatMap((e) => {
      const pkg = loaded.current.get(`${e.id}:${e.sha256}`);
      return pkg ? [[e.id, pkg] as const] : [];
    })));
  }, [actions]);

  useEffect(() => {
    refresh().catch((e) => setError(message(e)));
  }, [refresh]);

  useEffect(() => {
    store.list().then((all) => setOwn(all.map((p) => ({ id: p.id, name: p.manifest.name, pkg: { manifest: p.manifest, files: p.files } })))).catch(() => setOwn([]));
  }, [store]);

  async function run(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(message(e));
    }
  }

  async function edit(id: string) {
    try {
      setSession({ kind: "edit", seed: { id, pkg: loadTheme(await actions.fetchPackage(id)) } });
    } catch (e) {
      setError(message(e));
    }
  }

  async function duplicate(id: string) {
    await run(async () => {
      const pkg = loadTheme(await actions.fetchPackage(id));
      const name = t("themeeditor.copy_name", { name: pkg.manifest.name }).slice(0, 48);
      await actions.create(exportTheme({ ...pkg, manifest: { ...pkg.manifest, name } }));
    });
  }

  async function remove(entry: HubThemeEntry) {
    const ok = await confirm({
      title: t("settings.themeedit.delete_title", { name: entry.name }),
      body: t(entry.in_use ? "hub.admin.themes.delete_in_use" : "settings.themeedit.delete_body"),
      confirmLabel: t("settings.themeedit.delete"),
      danger: true,
    });
    if (ok) await run(() => actions.remove(entry.id));
  }

  async function publish(seed: ThemeSeed, pkg: ThemePackage) {
    const bytes = exportTheme(pkg);
    if (seed.id) await actions.publish(seed.id, bytes);
    else await actions.create(bytes);
    await refresh();
  }

  const inUse = entries?.find((e) => e.in_use);
  const inUsePackage = inUse ? packages[inUse.id] : undefined;
  const tiles: TileTheme[] = (entries ?? []).map((e) => ({
    id: e.id,
    name: e.name,
    colors: packages[e.id] ? manifestColors(packages[e.id].manifest, "dark") : builtinColors("dark"),
    inUse: e.in_use,
    editable: true,
  }));

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("hub.admin.look.theme_section")}</h2>
      {entries !== null && <p className="st-lead">{t(entries.length === 0 ? "hub.admin.look.themes_none" : "hub.admin.look.themes_hint")}</p>}
      {entries === null && !error && <p className="muted">{t("hub.admin.theme.loading")}</p>}
      {entries !== null && (
        <ThemeTiles
          tiles={tiles}
          onEdit={(id) => void edit(id)}
          menu={(id) => {
            const entry = entries.find((e) => e.id === id)!;
            return [
              ...(entry.in_use ? [] : [{ label: t("hub.admin.themes.use"), onSelect: () => void run(() => actions.use(id)) }]),
              { label: t("settings.themeedit.duplicate"), onSelect: () => void duplicate(id) },
              { label: t("settings.theme.export"), onSelect: () => void run(async () => downloadTheme(loadTheme(await actions.fetchPackage(id)))) },
              { label: t("settings.themeedit.remove"), danger: true, onSelect: () => void remove(entry) },
            ];
          }}
          onNew={() => setSession({ kind: "new" })}
        />
      )}
      {error && <p role="alert" className="error-text">{hubErrorText(error)}</p>}
      {dialog}
      {session?.kind === "new" && (
        <NewThemeDialog
          inUse={inUsePackage ? { name: inUse!.name, source: { pkg: inUsePackage } } : null}
          currentLabel={t("themeeditor.new.hub_current")}
          currentNone={t("themeeditor.new.hub_current_none")}
          own={own}
          onCancel={() => setSession(null)}
          onOpen={(pkg) => setSession({ kind: "edit", seed: { id: null, pkg } })}
        />
      )}
      {session?.kind === "edit" && (
        <ThemeEditor
          seed={session.seed}
          breadcrumb={[t("settings.menu.hub.theme")]}
          mainLabel={t("hub.admin.themes.publish")}
          initialScheme={session.seed.pkg.manifest.colors.dark ? "dark" : "light"}
          onMain={(pkg) => publish(session.seed, pkg)}
          onClose={() => setSession(null)}
        />
      )}
    </div>
  );
}
