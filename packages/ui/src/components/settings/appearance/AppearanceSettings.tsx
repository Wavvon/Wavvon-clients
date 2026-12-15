import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { currentLanguageId, languageOptions, resolveLanguage } from "@wavvon/i18n";
import type { ThemesController } from "../../../hooks/useThemes";
import { newPackageId } from "../../../themes/packageStore";
import { downloadTheme, resolveScheme, type ThemePackage } from "../../../themes/theme";
import type { SeedSource } from "../../../themes/themeSeed";
import { useConfirm } from "../../ConfirmDialog";
import { burstsEnabled, setBurstsEnabled } from "../../SoundboardBurst";
import { LanguagesGallery } from "../../LanguagesGallery";
import { ThemesGallery } from "../../ThemesGallery";
import { NewThemeDialog } from "../../theme-editor/NewThemeDialog";
import { ThemeEditor, type ThemeSeed } from "../../theme-editor/ThemeEditor";
import { useDraftSection } from "../SettingsDraft";
import { useSettingsSubpage } from "../SettingsSubpage";
import { AppearancePage, type AppearanceValues, type MemberListChoice } from "./AppearancePage";
import { chooseLanguage } from "./languageChoice";
import { MODE_LABEL } from "../../theme-editor/themeLabels";
import { builtinColors, manifestColors, type TileTheme } from "./ThemeTiles";
import { applyStatusColours, serializeStatusColours, type StatusColours } from "../../../themes/statusColours";

interface Props {
  themes: ThemesController;
  /** The client's own version, recorded on the translations made here. */
  clientVersion: string;
  /** The directory the galleries read; without it "Sfoglia i temi" and "Sfoglia le lingue" are inert. */
  gallery?: { fetchWithTimeout: (url: string) => Promise<Response>; discoveryUrl: string };
  /** The colour-vision layer, kept by the app in the synced prefs. */
  statusColours: { value: StatusColours; onChange: (next: StatusColours) => void };
}

type View = { kind: "list" } | { kind: "gallery" } | { kind: "languages" };
type Session = { kind: "new" } | { kind: "edit"; seed: ThemeSeed };

type Edits = Partial<AppearanceValues>;

function dropTile(e: Edits): Edits {
  const { tile: _tile, ...rest } = e;
  return rest;
}

function memberListOf(layout: ThemesController["userLayout"]): MemberListChoice {
  return layout.member_list === "left" || layout.member_list === "hidden" ? layout.member_list : "";
}

/** Aspetto, its theme tiles with the editor over them, and Sfoglia i temi, edited as one draft. */
export function AppearanceSettings({ themes, clientVersion, gallery, statusColours }: Props) {
  const { t, i18n } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [view, setView] = useState<View>({ kind: "list" });
  const [session, setSession] = useState<Session | null>(null);
  const [edits, setEdits] = useState<Partial<AppearanceValues>>({});
  const [, rerender] = useState(0);
  const [savedBursts, setSavedBursts] = useState(burstsEnabled);

  useEffect(() => {
    const h = () => rerender((n) => n + 1);
    i18n.on("wavvonLanguagesChanged", h);
    return () => i18n.off("wavvonLanguagesChanged", h);
  }, [i18n]);

  const base: AppearanceValues = {
    tile: themes.active ? themes.active.id : themes.mode === "system" ? "" : themes.mode,
    hubThemes: themes.hubThemesOn,
    memberList: memberListOf(themes.userLayout),
    volume: themes.soundVolume,
    bursts: savedBursts,
    language: currentLanguageId(),
    statusColours: statusColours.value,
  };
  const values: AppearanceValues = { ...base, ...edits };
  const valueKeys = (Object.keys(edits) as (keyof AppearanceValues)[]).filter((k) =>
    k === "statusColours"
      ? serializeStatusColours(edits.statusColours!) !== serializeStatusColours(base.statusColours)
      : edits[k] !== base[k]);

  const patch = useCallback((p: Partial<AppearanceValues>) => {
    // Shown at once, before Save, so the samples and the warnings read the
    // colours being chosen; Cancel puts the saved ones back.
    if (p.statusColours) applyStatusColours(p.statusColours);
    setEdits((e) => ({ ...e, ...p }));
  }, []);

  async function save() {
    if (valueKeys.includes("tile")) {
      if (values.tile === "dark" || values.tile === "light") {
        themes.select(null);
        themes.setMode(values.tile);
      } else themes.select(values.tile);
    }
    if (valueKeys.includes("hubThemes")) themes.setHubThemesOn(values.hubThemes);
    if (valueKeys.includes("memberList")) themes.setUserLayout("member_list", values.memberList || null);
    if (valueKeys.includes("volume")) themes.setSoundVolume(values.volume);
    if (valueKeys.includes("bursts")) {
      setBurstsEnabled(values.bursts);
      setSavedBursts(values.bursts);
    }
    if (valueKeys.includes("language")) await chooseLanguage(values.language);
    if (valueKeys.includes("statusColours")) statusColours.onChange(values.statusColours);
    setEdits({});
  }

  function reset() {
    if (edits.statusColours) applyStatusColours(statusColours.value);
    setEdits({});
  }

  useDraftSection("appearance", valueKeys.length, save, reset);

  const toList = useCallback(() => setView({ kind: "list" }), []);
  useSettingsSubpage(
    view.kind === "gallery"
      ? { title: t("settings.theme.gallery.title"), onBack: toList }
      : view.kind === "languages"
        ? { title: t("settings.language.gallery.title"), onBack: toList }
        : null,
  );

  const dropLanguage = useCallback(() => setEdits(({ language: _language, ...rest }) => rest), []);

  const scheme = resolveScheme(null, themes.mode, themes.systemDark);
  const own = themes.themes;
  const ownPackage = (id: string): ThemePackage | undefined => {
    const p = own.find((x) => x.id === id);
    return p && { manifest: p.manifest, files: p.files };
  };

  function wornSource(): { name: string; source: SeedSource } {
    const worn = themes.active ?? (themes.hubThemesOn ? themes.hubTheme : null);
    if (worn) return { name: worn.manifest.name, source: { pkg: { manifest: worn.manifest, files: worn.files } } };
    return { name: t(MODE_LABEL[scheme]), source: { builtin: scheme } };
  }

  async function duplicate(id: string) {
    const p = own.find((x) => x.id === id);
    if (!p) return;
    await themes.saveTheme({ ...p, id: newPackageId(), sha256: undefined, manifest: { ...p.manifest, name: t("themeeditor.copy_name", { name: p.manifest.name }).slice(0, 48) } });
  }

  async function remove(id: string) {
    const name = own.find((x) => x.id === id)?.manifest.name ?? "";
    const ok = await confirm({
      title: t("settings.themeedit.delete_title", { name }),
      body: t(values.tile === id ? "settings.themeedit.delete_in_use" : "settings.themeedit.delete_body"),
      confirmLabel: t("settings.themeedit.delete"),
      danger: true,
    });
    if (!ok) return;
    await themes.remove(id);
    setEdits((e) => (e.tile === id ? dropTile(e) : e));
  }

  async function wear(seed: ThemeSeed, pkg: ThemePackage) {
    const id = seed.id ?? newPackageId();
    await themes.saveTheme({ id, ...pkg });
    themes.select(id);
    setEdits(dropTile);
  }

  if (view.kind === "gallery" && gallery) {
    return (
      <section>
        <ThemesGallery controller={themes} fetchWithTimeout={gallery.fetchWithTimeout} discoveryUrl={gallery.discoveryUrl} />
      </section>
    );
  }

  if (view.kind === "languages" && gallery) {
    return (
      <section>
        <LanguagesGallery fetchWithTimeout={gallery.fetchWithTimeout} discoveryUrl={gallery.discoveryUrl} onLanguageChanged={dropLanguage} />
      </section>
    );
  }

  const tiles: TileTheme[] = [
    ...(["dark", "light"] as const).map((s) => ({ id: s, name: t(MODE_LABEL[s]), colors: builtinColors(s) })),
    ...own.map((p) => ({ id: p.id, name: p.manifest.name, colors: manifestColors(p.manifest, scheme), editable: true })),
  ];

  return (
    <>
      <AppearancePage
        values={values}
        patch={patch}
        languages={languageOptions()}
        clientVersion={clientVersion}
        onPackInstalled={(id) => patch({ language: id })}
        onPackRemoved={(id) => {
          if (values.language === id) patch({ language: resolveLanguage(null, navigator.language) });
        }}
        tiles={tiles}
        onEditTheme={(id) => {
          const pkg = ownPackage(id);
          if (pkg) setSession({ kind: "edit", seed: { id, pkg } });
        }}
        themeMenu={(id) => [
          { label: t("settings.themeedit.duplicate"), onSelect: () => void duplicate(id) },
          { label: t("settings.theme.export"), onSelect: () => { const pkg = ownPackage(id); if (pkg) downloadTheme(pkg); } },
          { label: t("settings.themeedit.remove"), danger: true, onSelect: () => void remove(id) },
        ]}
        onNewTheme={() => setSession({ kind: "new" })}
        onBrowse={gallery ? () => setView({ kind: "gallery" }) : undefined}
        onBrowseLanguages={gallery ? () => setView({ kind: "languages" }) : undefined}
      />
      {dialog}
      {session?.kind === "new" && (
        <NewThemeDialog
          inUse={wornSource()}
          own={own.map((p) => ({ id: p.id, name: p.manifest.name, pkg: { manifest: p.manifest, files: p.files } }))}
          onCancel={() => setSession(null)}
          onOpen={(pkg) => setSession({ kind: "edit", seed: { id: null, pkg } })}
        />
      )}
      {session?.kind === "edit" && (
        <ThemeEditor
          seed={session.seed}
          breadcrumb={[t("settings.menu.user.appearance")]}
          mainLabel={t("themeeditor.save_and_use")}
          initialScheme={resolveScheme(session.seed.pkg.manifest, themes.mode, themes.systemDark)}
          onMain={(pkg) => wear(session.seed, pkg)}
          onClose={() => setSession(null)}
        />
      )}
    </>
  );
}
