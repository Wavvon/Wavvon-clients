import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { currentLanguageId, languageOptions, resolveLanguage } from "@wavvon/i18n";
import type { ThemesController } from "../../../hooks/useThemes";
import type { StoredPackage } from "../../../themes/packageStore";
import { resolveScheme, type ThemeManifest } from "../../../themes/theme";
import { burstsEnabled, setBurstsEnabled } from "../../SoundboardBurst";
import { ThemesGallery } from "../../ThemesGallery";
import { useDraftSection } from "../SettingsDraft";
import { useSettingsSubpage } from "../SettingsSubpage";
import { AppearancePage, type AppearanceValues, type MemberListChoice } from "./AppearancePage";
import { chooseLanguage } from "./languageChoice";
import { ThemeEditorPage, type ThemeField } from "./ThemeEditorPage";
import { packageTile } from "./ThemeTiles";

type Pkg = StoredPackage<ThemeManifest>;

interface Props {
  themes: ThemesController;
  /** The client's own version, recorded on the translations made here. */
  clientVersion: string;
  /** The directory the theme gallery reads; without it "Sfoglia i temi" is inert. */
  gallery?: { fetchWithTimeout: (url: string) => Promise<Response>; discoveryUrl: string };
}

type View = { kind: "list" } | { kind: "edit"; id: string } | { kind: "gallery" };

interface ThemeDraft {
  pkg: Pkg;
  touched: Set<ThemeField>;
}

function memberListOf(layout: ThemesController["userLayout"]): MemberListChoice {
  return layout.member_list === "left" || layout.member_list === "hidden" ? layout.member_list : "";
}

/** Aspetto and its second levels (Modifica tema, Sfoglia i temi), edited as one draft. */
export function AppearanceSettings({ themes, clientVersion, gallery }: Props) {
  const { t, i18n } = useTranslation();
  const [view, setView] = useState<View>({ kind: "list" });
  const [edits, setEdits] = useState<Partial<AppearanceValues>>({});
  const [drafts, setDrafts] = useState<Record<string, ThemeDraft>>({});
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
  };
  const values: AppearanceValues = { ...base, ...edits };
  const valueKeys = (Object.keys(edits) as (keyof AppearanceValues)[]).filter((k) => edits[k] !== base[k]);
  const themeChanges = Object.values(drafts).reduce((n, d) => n + d.touched.size, 0);

  const patch = useCallback((p: Partial<AppearanceValues>) => setEdits((e) => ({ ...e, ...p })), []);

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
    for (const d of Object.values(drafts)) await themes.saveTheme(d.pkg);
    if (valueKeys.includes("language")) await chooseLanguage(values.language);
    setEdits({});
    setDrafts({});
  }

  function reset() {
    setEdits({});
    setDrafts({});
  }

  useDraftSection("appearance", valueKeys.length + themeChanges, save, reset);

  const editing = view.kind === "edit" ? view.id : null;
  const basePkg = editing ? themes.themes.find((p) => p.id === editing) : undefined;
  const editPkg = editing ? (drafts[editing]?.pkg ?? basePkg) : undefined;

  useEffect(() => {
    if (editing && !basePkg) setView({ kind: "list" });
  }, [editing, basePkg]);

  const toList = useCallback(() => setView({ kind: "list" }), []);
  useSettingsSubpage(
    view.kind === "gallery"
      ? { title: t("settings.theme.gallery.title"), onBack: toList }
      : editPkg
        ? { title: t("settings.themeedit.title", { name: editPkg.manifest.name }), onBack: toList }
        : null,
  );

  function editTheme(field: ThemeField, pkg: Pkg) {
    setDrafts((d) => ({ ...d, [pkg.id]: { pkg, touched: new Set(d[pkg.id]?.touched).add(field) } }));
  }

  async function deleteTheme(id: string) {
    const name = themes.themes.find((p) => p.id === id)?.manifest.name ?? "";
    if (!window.confirm(t("settings.themeedit.delete_confirm", { name }))) return;
    await themes.remove(id);
    setDrafts((d) => {
      const { [id]: _gone, ...rest } = d;
      return rest;
    });
    setEdits((e) => (e.tile === id ? { ...e, tile: undefined } : e));
    toList();
  }

  if (view.kind === "gallery" && gallery) {
    return (
      <section>
        <ThemesGallery controller={themes} fetchWithTimeout={gallery.fetchWithTimeout} discoveryUrl={gallery.discoveryUrl} />
      </section>
    );
  }

  if (editPkg) {
    return (
      <ThemeEditorPage
        pkg={editPkg}
        mode={themes.mode}
        systemDark={themes.systemDark}
        onEdit={editTheme}
        onDelete={() => void deleteTheme(editPkg.id)}
      />
    );
  }

  const scheme = resolveScheme(null, themes.mode, themes.systemDark);
  return (
    <AppearancePage
      values={values}
      patch={patch}
      languages={languageOptions()}
      clientVersion={clientVersion}
      onPackInstalled={(id) => patch({ language: id })}
      onPackRemoved={(id) => {
        if (values.language === id) patch({ language: resolveLanguage(null, navigator.language) });
      }}
      customThemes={themes.themes.map((p) => packageTile(drafts[p.id]?.pkg ?? p, scheme))}
      onEditTheme={(id) => setView({ kind: "edit", id })}
      onCreateTheme={() => void themes.create(t("settings.theme.new_name")).then((p) => setView({ kind: "edit", id: p.id }))}
      onInstallTheme={async (bytes) => void (await themes.install(bytes))}
      onBrowse={gallery ? () => setView({ kind: "gallery" }) : undefined}
    />
  );
}
