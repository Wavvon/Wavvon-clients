import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { loadContext, type ContextCatalogue } from "@wavvon/i18n";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { downloadLangPackJson, loadLangPack, type LangManifest } from "../../languages/langPack";
import {
  analyze, AREA_LABEL, areaStats, changedKeys, coveragePercent, FILTER_LABEL, filterCounts, keysAddedSince, keysInView, knownKeys, recordedSourceKeys, releaseLabel, withText, type View,
} from "../../languages/translationModel";
import { CloseIcon } from "../Icons";
import { useConfirm } from "../ConfirmDialog";
import { TranslationOverlay } from "./TranslationOverlay";
import { useDraftSection } from "../settings/SettingsDraft";
import { TranslationKeyList } from "./TranslationKeyList";
import { TranslationKeyPanel } from "./TranslationKeyPanel";
import { TranslationNav } from "./TranslationNav";
import type { TranslationSeed } from "./translationSession";
import { errorText } from "../../utils/hubErrorText";

interface Props {
  seed: TranslationSeed;
  /** Where the editor was opened from: "Settings", "Appearance", "Language". */
  breadcrumb: string[];
  /** "Installa" on the user side, "Pubblica sull'hub" on the hub side. */
  mainLabel: string;
  /** Stores the translation; the editor closes when it resolves. */
  onMain: (manifest: LangManifest) => Promise<void>;
  onClose: () => void;
}

const message = (e: unknown) => (errorText(e));

/** The translation editor, full window over the page it was opened from. */
export function TranslationEditor({ seed, breadcrumb, mainLabel, onMain, onClose }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const { manifest } = seed;
  const [baseline, setBaseline] = useState(manifest.strings);
  const [strings, setStrings] = useState(manifest.strings);
  const [selected, setSelected] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [view, setView] = useState<View>({ kind: "area", id: "chat" });
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [context, setContext] = useState<ContextCatalogue>({});
  const fileRef = useRef<HTMLInputElement>(null);

  const effective = useMemo(() => withText(strings, selected, text), [strings, selected, text]);
  const analysis = useMemo(() => analyze(strings, manifest.code), [strings, manifest.code]);
  const known = useMemo(() => (manifest.source_keys ? knownKeys(manifest.source_keys, manifest.strings) : null), [manifest]);
  const since = known && manifest.client_version ? releaseLabel(manifest.client_version) : null;
  const added = useMemo(() => (since && known ? keysAddedSince(known) : null), [since, known]);
  const counts = filterCounts(strings, analysis, added);
  const keys = useMemo(() => keysInView(view, { strings, analysis, added, query }), [view, strings, analysis, added, query]);
  const active = selected ?? keys[0] ?? null;
  const unsaved = changedKeys(effective, baseline);

  useEffect(() => {
    let live = true;
    void loadContext().then((c) => live && setContext(c)).catch(() => {});
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (selected === null && keys[0]) {
      setSelected(keys[0]);
      setText(strings[keys[0]] ?? "");
    }
  }, [selected, keys, strings]);

  const build = (from: Record<string, string>): LangManifest => ({
    ...manifest,
    ...(known ? { source_keys: recordedSourceKeys(known, from) } : {}),
    strings: from,
  });

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await onMain(build(effective));
      setBaseline(effective);
      onClose();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function requestClose() {
    if (unsaved > 0) {
      const ok = await confirm({
        title: t("translations.discard.title", { name: manifest.name }),
        body: t("translations.discard.body", { count: unsaved }),
        confirmLabel: t("translations.discard.confirm"),
        danger: true,
      });
      if (!ok) return;
    }
    onClose();
  }

  useCloseOnEscape(() => void requestClose());
  useDraftSection("translation-editor", unsaved, submit, () => {}, undefined, true);

  function select(key: string) {
    setStrings(effective);
    setSelected(key);
    setText(effective[key] ?? "");
  }

  function chooseView(next: View) {
    setStrings(effective);
    setQuery("");
    setView(next);
    setSelected(null);
    setText("");
  }

  const at = active ? keys.indexOf(active) : -1;

  function saveAndNext() {
    const next = keys[at + 1];
    setStrings(effective);
    if (next) {
      setSelected(next);
      setText(effective[next] ?? "");
    }
  }

  async function importFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const incoming = loadLangPack(new Uint8Array(await file.arrayBuffer())).manifest.strings;
      const next = { ...effective };
      let taken = 0;
      for (const [k, v] of Object.entries(incoming)) {
        if (v !== "" && !next[k]) {
          next[k] = v;
          taken++;
        }
      }
      setStrings(next);
      if (selected) setText(next[selected] ?? "");
      setError(null);
      setNotice(t("translations.import.done", { count: taken }));
    } catch (err) {
      setNotice(null);
      setError(message(err));
    }
  }

  const title = query.trim()
    ? t("translations.list.results", { count: keys.length })
    : view.kind === "area"
      ? t("translations.list.area", { area: t(AREA_LABEL[view.id]), count: keys.length })
      : t("translations.list.area", { area: t(FILTER_LABEL[view.id], { version: since ?? "" }), count: keys.length });

  return (
    <TranslationOverlay label={t("translations.editor.title", { name: manifest.name })}>
      <header className="tr-head">
        <div className="tr-head-title">
          <span className="tr-crumb">{breadcrumb.join(" › ")}</span>
          <h1>
            {manifest.name}
            <span className="tr-percent"> · {t("translations.editor.percent", { percent: coveragePercent(analysis) })}</span>
          </h1>
        </div>
        <input className="tr-search" type="search" aria-label={t("translations.editor.search_aria")} placeholder={t("translations.editor.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="button" className="btn-small" onClick={() => fileRef.current?.click()}>{t("translations.editor.import")}</button>
        <button type="button" className="btn-small" onClick={() => downloadLangPackJson(build(effective))}>{t("translations.editor.export")}</button>
        <button type="button" className="btn-small primary" disabled={busy} onClick={() => void submit()}>{mainLabel}</button>
        <button type="button" className="tr-close" aria-label={t("translations.editor.close")} onClick={() => void requestClose()}><CloseIcon size={18} /></button>
      </header>
      {(error || notice) && (
        <p role={error ? "alert" : "status"} className={`tr-status${error ? " bad" : ""}`}>{error ?? notice}</p>
      )}
      <div className="tr-body">
        <TranslationNav stats={areaStats(analysis)} counts={counts} view={view} since={since} onView={chooseView} />
        <TranslationKeyList title={title} keys={keys} selected={active} strings={strings} invalid={analysis.invalid} onSelect={select} />
        {active ? (
          <TranslationKeyPanel
            key={active}
            langKey={active}
            context={context[active]}
            languageName={manifest.name}
            locale={manifest.code}
            text={active === selected ? text : (strings[active] ?? "")}
            index={Math.max(at, 0)}
            total={keys.length}
            newSince={added?.has(active) && since ? since : null}
            onText={(next) => { if (active !== selected) setSelected(active); setText(next); }}
            onPrevious={() => at > 0 && select(keys[at - 1])}
            onSaveDraft={() => setStrings(effective)}
            onSaveNext={saveAndNext}
          />
        ) : (
          <p className="tr-empty tr-panel">{t("translations.list.empty")}</p>
        )}
      </div>
      <input ref={fileRef} type="file" accept=".wavvonlang,.json,application/json,application/zip" hidden onChange={importFile} aria-label={t("translations.editor.import")} />
      {dialog}
    </TranslationOverlay>
  );
}
