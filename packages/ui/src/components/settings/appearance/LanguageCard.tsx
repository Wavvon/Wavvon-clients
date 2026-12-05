import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { LanguageOption } from "@wavvon/i18n";
import { installLangPack, removeLangPack } from "../../../languages/langPack";
import { SettingsCard, SettingsCardRow } from "../voice/SettingsCard";

interface Props {
  options: LanguageOption[];
  value: string;
  onChange: (id: string) => void;
  onInstalled: (id: string) => void;
  onRemoved: (id: string) => void;
}

/** The Lingua card of Aspetto: the app language and the packs installed from file. */
export function LanguageCard({ options, value, onChange, onInstalled, onRemoved }: Props) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const label = (o: LanguageOption) =>
    o.coverage === undefined
      ? o.label
      : t(o.source === "hub" ? "settings.language.hub_coverage" : "settings.language.coverage", {
          label: o.label,
          percent: Math.round(o.coverage * 100),
        });
  const installed = options.filter((o) => o.source === "user");

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const pack = await installLangPack(new Uint8Array(await file.arrayBuffer()));
      setError(null);
      onInstalled(pack.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("settings.language.invalid"));
    }
  }

  async function remove(id: string) {
    await removeLangPack(id);
    onRemoved(id);
  }

  return (
    <SettingsCard>
      <SettingsCardRow title={t("settings.appearance.app_language")} htmlFor="settings-language">
        <select id="settings-language" value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => <option key={o.id} value={o.id}>{label(o)}</option>)}
        </select>
      </SettingsCardRow>
      <SettingsCardRow
        title={t("settings.appearance.packs")}
        description={installed.length === 0
          ? t("settings.language.none")
          : installed.map((o) => t("settings.appearance.pack_installed", { label: label(o) })).join(" · ")}
        below={error ? <span role="alert" className="vs-row-desc vs-error">{error}</span> : undefined}
      >
        <div className="vs-inline">
          {installed.map((o) => (
            <button key={o.id} type="button" className="btn-small" onClick={() => void remove(o.id)}>
              {t("settings.appearance.pack_remove", { label: o.label })}
            </button>
          ))}
          <button type="button" className="btn-small" onClick={() => fileRef.current?.click()}>{t("settings.language.install")}</button>
        </div>
      </SettingsCardRow>
      <input ref={fileRef} type="file" accept=".wavvonlang,application/zip" hidden onChange={onFile} aria-label={t("settings.language.install_aria")} />
    </SettingsCard>
  );
}
