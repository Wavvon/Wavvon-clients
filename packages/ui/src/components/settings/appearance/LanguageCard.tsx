import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n, { currentLanguageId, setLanguage, type LanguageOption } from "@wavvon/i18n";
import {
  deviceLanguageStore, downloadLangPackJson, removeLangPack, saveLangPack,
  type LangManifest, type LanguageStore, type StoredLangPack,
} from "../../../languages/langPack";
import { useConfirm } from "../../ConfirmDialog";
import { LanguagePackRow } from "../../translations/LanguagePackRow";
import { TranslationSessionView } from "../../translations/TranslationSessionView";
import type { TranslationSession } from "../../translations/translationSession";
import { SettingsCard, SettingsCardRow } from "../voice/SettingsCard";

interface Props {
  options: LanguageOption[];
  value: string;
  onChange: (id: string) => void;
  onInstalled: (id: string) => void;
  onRemoved: (id: string) => void;
  /** The client's own version, recorded on a translation made here. */
  clientVersion: string;
  /** Absent where the directory is not configured; the link is then inert. */
  onBrowse?: () => void;
  store?: LanguageStore;
}

/** The Lingua card of Aspetto: the app language, the packs on this device, and where a translation starts. */
export function LanguageCard({ options, value, onChange, onInstalled, onRemoved, clientVersion, onBrowse, store = deviceLanguageStore }: Props) {
  const { t, i18n: i18nHook } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [stored, setStored] = useState<StoredLangPack[]>([]);
  const [session, setSession] = useState<TranslationSession | null>(null);
  const installed = options.filter((o) => o.source === "user");
  const installedKey = installed.map((o) => o.id).join();

  const reload = useCallback(() => {
    store.list().then(setStored).catch(() => setStored([]));
  }, [store]);
  useEffect(reload, [reload, installedKey]);

  const label = (o: LanguageOption) =>
    o.coverage === undefined
      ? o.label
      : t(o.source === "hub" ? "settings.language.hub_coverage" : "settings.language.coverage", {
          label: o.label,
          percent: Math.round(o.coverage * 100),
        });

  function describe(o: LanguageOption): string {
    const pack = stored.find((p) => p.id === o.id);
    const percent = Math.round((o.coverage ?? 0) * 100);
    if (pack?.origin === "made" && pack.savedAt) {
      const date = new Date(pack.savedAt).toLocaleDateString(i18nHook.language, { day: "numeric", month: "long" });
      return t("translations.row.made", { percent, date });
    }
    return t("translations.row.file", { percent });
  }

  async function manifestOf(id: string): Promise<LangManifest> {
    const pack = (await store.list()).find((p) => p.id === id);
    if (!pack) throw new Error(t("translations.missing_pack"));
    return pack.manifest;
  }

  async function edit(id: string) {
    setSession({ kind: "edit", seed: { id, manifest: await manifestOf(id) } });
  }

  async function remove(o: LanguageOption) {
    const ok = await confirm({
      title: t("translations.remove.title", { name: o.label }),
      body: t("translations.remove.body"),
      confirmLabel: t("translations.remove.confirm"),
      danger: true,
    });
    if (!ok) return;
    await removeLangPack(o.id, store);
    onRemoved(o.id);
    reload();
  }

  async function install(manifest: LangManifest, id: string | null) {
    const pack = await saveLangPack(manifest, id, store);
    if (currentLanguageId() === pack.id) await setLanguage(pack.id);
    i18n.emit("wavvonLanguagesChanged");
    if (id === null) onInstalled(pack.id);
    reload();
  }

  return (
    <>
    <SettingsCard>
      <SettingsCardRow title={t("settings.appearance.app_language")} htmlFor="settings-language">
        <select id="settings-language" value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => <option key={o.id} value={o.id}>{label(o)}</option>)}
        </select>
      </SettingsCardRow>
      {installed.map((o) => (
        <LanguagePackRow
          key={o.id}
          name={o.label}
          description={describe(o)}
          onEdit={() => void edit(o.id)}
          menu={[
            { label: t("translations.export"), onSelect: () => void manifestOf(o.id).then(downloadLangPackJson) },
            { label: t("translations.remove"), danger: true, onSelect: () => void remove(o) },
          ]}
        />
      ))}
      <div className="vs-row">
        <button type="button" className="pc-link" onClick={() => setSession({ kind: "new" })}>+ {t("translations.new_link")}</button>
      </div>
      <SettingsCardRow title={t("settings.appearance.others_languages")} description={onBrowse ? undefined : t("directory.unavailable")}>
        <button type="button" className="pc-link" disabled={!onBrowse} onClick={onBrowse}>{t("settings.appearance.browse_languages")}</button>
      </SettingsCardRow>
    </SettingsCard>
    {dialog}
      <TranslationSessionView
        session={session}
        onSession={setSession}
        clientVersion={clientVersion}
        packs={installed.map((o) => ({ id: o.id, label: o.label, percent: Math.round((o.coverage ?? 0) * 100) }))}
        loadPack={manifestOf}
        breadcrumb={[t("settings.title"), t("settings.menu.user.appearance"), t("settings.language.label")]}
        mainLabel={t("translations.editor.install")}
        onMain={install}
      />
    </>
  );
}
