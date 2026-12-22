import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { packCoverage, sanitizePackStrings } from "@wavvon/i18n";
import { downloadLangPackJson, exportLangPack, loadLangPack, type LangManifest } from "../../languages/langPack";
import type { HubLanguagesInfo } from "../../languages/hubLanguages";
import { useConfirm } from "../ConfirmDialog";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { LanguagePackRow } from "../translations/LanguagePackRow";
import { TranslationSessionView } from "../translations/TranslationSessionView";
import type { TranslationSession } from "../translations/translationSession";
import type { HubLanguagesActions } from "./HubThemeLanguagesPage";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

const message = (e: unknown) => (errorText(e));

/** The hub's language packs: what the owner uploaded, and where a translation starts or is edited. */
export function HubLanguagesCard({ actions, clientVersion }: { actions: HubLanguagesActions; clientVersion: string }) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [info, setInfo] = useState<HubLanguagesInfo | null>(null);
  const [percents, setPercents] = useState<Record<string, number>>({});
  const [session, setSession] = useState<TranslationSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    actions.list().then(setInfo).catch((e) => setError(message(e)));
  }, [actions]);

  useEffect(() => {
    let live = true;
    for (const p of info?.packs ?? []) {
      if (p.sha256 in percents) continue;
      actions.fetch(p.sha256)
        .then((bytes) => {
          const { manifest } = loadLangPack(bytes);
          const percent = Math.round(packCoverage(sanitizePackStrings(manifest.strings, manifest.code)) * 100);
          if (live) setPercents((c) => ({ ...c, [p.sha256]: percent }));
        })
        .catch(() => {});
    }
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, actions]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setInfo(await actions.list());
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  const manifestOf = async (sha256: string): Promise<LangManifest> => loadLangPack(await actions.fetch(sha256)).manifest;

  async function edit(sha256: string) {
    try {
      setSession({ kind: "edit", seed: { id: null, manifest: await manifestOf(sha256) } });
    } catch (e) {
      setError(message(e));
    }
  }

  async function take(p: { name: string; sha256: string }) {
    const ok = await confirm({
      title: t("translations.unpublish.title", { name: p.name }),
      body: t("translations.unpublish.body"),
      confirmLabel: t("translations.unpublish.confirm"),
      danger: true,
    });
    if (ok) void run(() => actions.remove(p.sha256));
  }

  const publish = async (manifest: LangManifest) => {
    await actions.upload(exportLangPack({ manifest, files: {} }));
    setInfo(await actions.list());
  };

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("hub.admin.look.language_section")}</h2>
      <p className="st-lead">{t("hub.admin.look.languages_hint")}</p>
      <SettingsCard>
        {info?.packs.length === 0 && <p className="md-empty">{t("hub.admin.look.languages_none")}</p>}
        {info?.packs.map((p) => (
          <LanguagePackRow
            key={p.sha256}
            name={p.name}
            description={t("translations.row.hub", { percent: percents[p.sha256] ?? "…" })}
            disabled={busy}
            onEdit={() => void edit(p.sha256)}
            menu={[
              { label: t("translations.export"), onSelect: () => void manifestOf(p.sha256).then(downloadLangPackJson).catch((e) => setError(message(e))) },
              { label: t("translations.take_off"), danger: true, onSelect: () => void take(p) },
            ]}
          />
        ))}
        <div className="vs-row">
          <button type="button" className="pc-link" disabled={busy || !info} onClick={() => setSession({ kind: "new" })}>+ {t("translations.new_link")}</button>
        </div>
      </SettingsCard>
      {error && <p role="alert" className="error-text">{hubErrorText(error)}</p>}
      {dialog}
      <TranslationSessionView
        session={session}
        onSession={setSession}
        clientVersion={clientVersion}
        packs={(info?.packs ?? []).map((p) => ({ id: p.sha256, label: p.name, percent: percents[p.sha256] ?? 0 }))}
        loadPack={manifestOf}
        taken={Object.fromEntries((info?.packs ?? []).map((p) => [p.code, p.name]))}
        breadcrumb={[t("settings.menu.hub.theme"), t("hub.admin.look.language_section")]}
        mainLabel={t("translations.editor.publish")}
        onMain={publish}
      />
    </div>
  );
}
