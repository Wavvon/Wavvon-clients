import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LANGUAGES, officialCatalogue, TRANSLATABLE_KEYS } from "@wavvon/i18n";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { loadLangPack, type LangManifest } from "../../languages/langPack";
import { FocusTrap } from "../FocusTrap";
import type { TranslationSeed } from "./translationSession";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

type Start = "empty" | "app" | "pack" | "file";

export interface StartPack {
  id: string;
  label: string;
  /** 0 to 100. */
  percent: number;
}

interface Props {
  /** The packs "Un pacchetto che hai" offers: the installed ones, or the hub's. */
  packs: StartPack[];
  loadPack: (id: string) => Promise<LangManifest>;
  /** Codes the hub already has a pack for, with its name: publishing replaces it. */
  taken?: Record<string, string>;
  /** The client's own version, recorded on a pack that starts from nothing or from the app. */
  clientVersion: string;
  onCancel: () => void;
  onOpen: (seed: TranslationSeed) => void;
}

const APP_LANGUAGES = LANGUAGES.filter((l) => l.id !== "en");
const message = (e: unknown) => (errorText(e));

function canonicalCode(raw: string): string | null {
  try {
    return raw.trim() ? Intl.getCanonicalLocales(raw.trim())[0] : null;
  } catch {
    return null;
  }
}

/** "Nuova traduzione": a name, a code, and what to start from. */
export function NewTranslationDialog({ packs, loadPack, taken, clientVersion, onCancel, onOpen }: Props) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [start, setStart] = useState<Start>("empty");
  const [appLanguage, setAppLanguage] = useState(APP_LANGUAGES[0].id);
  const [packId, setPackId] = useState(packs[0]?.id ?? "");
  const [file, setFile] = useState<{ fileName: string; manifest: LangManifest } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useCloseOnEscape(onCancel);

  const canonical = canonicalCode(code);
  const trimmed = name.trim();
  const ready = trimmed.length > 0 && trimmed.length <= 48 && canonical !== null && (start !== "file" || file !== null) && (start !== "pack" || packId !== "");
  const replaces = canonical && taken?.[canonical];

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    try {
      const manifest = loadLangPack(new Uint8Array(await picked.arrayBuffer())).manifest;
      setFile({ fileName: picked.name, manifest });
      setStart("file");
      setError(null);
      if (!name.trim()) setName(manifest.name);
      if (!code.trim()) setCode(manifest.code);
    } catch (err) {
      setFile(null);
      setError(message(err));
    }
  }

  async function open() {
    if (!ready || !canonical) return;
    setBusy(true);
    setError(null);
    try {
      let strings: Record<string, string> = {};
      let clientVersionOf: string | undefined = clientVersion;
      let sourceKeys: readonly string[] | undefined = TRANSLATABLE_KEYS;
      if (start === "app") {
        const catalogue = await officialCatalogue(appLanguage);
        strings = Object.fromEntries(TRANSLATABLE_KEYS.filter((k) => catalogue[k] !== undefined).map((k) => [k, catalogue[k]]));
      } else if (start === "pack") {
        const source = await loadPack(packId);
        strings = { ...source.strings };
        clientVersionOf = source.client_version;
        sourceKeys = source.source_keys;
      } else if (start === "file" && file) {
        strings = { ...file.manifest.strings };
        clientVersionOf = file.manifest.client_version;
        sourceKeys = file.manifest.source_keys;
      }
      onOpen({
        id: null,
        manifest: {
          format: "wavvon.lang",
          version: 1,
          code: canonical,
          name: trimmed,
          ...(clientVersionOf ? { client_version: clientVersionOf } : {}),
          ...(sourceKeys ? { source_keys: sourceKeys.filter((k) => !strings[k]) } : {}),
          strings,
        },
      });
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  const radio = (id: Start, title: string, hint: string | undefined, control: React.ReactNode, disabled?: boolean) => (
    <label className={`tr-start${start === id ? " on" : ""}${disabled ? " disabled" : ""}`}>
      <input type="radio" name="tr-start" checked={start === id} disabled={disabled} onChange={() => setStart(id)} />
      <span className="tr-start-text">{title}{hint && <span className="tr-hint">{hint}</span>}</span>
      {control}
    </label>
  );

  return (
    <div className="modal-overlay" onClick={onCancel} role="dialog" aria-modal="true" aria-label={t("translations.new.title")}>
      <FocusTrap>
        <div className="modal tr-dialog" onClick={(e) => e.stopPropagation()}>
          <h3>{t("translations.new.title")}</h3>
          <div className="tr-dialog-names">
            <label className="tr-dialog-field">
              <span className="tr-label">{t("translations.new.name")}</span>
              <input value={name} maxLength={48} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="tr-dialog-field code">
              <span className="tr-label">{t("translations.new.code")}</span>
              <input className="tr-mono-input" value={code} aria-invalid={code.trim() !== "" && canonical === null} onChange={(e) => setCode(e.target.value)} />
            </label>
          </div>
          <span className="tr-label">{t("translations.new.start")}</span>
          {radio("empty", t("translations.new.empty"), t("translations.new.empty_hint"), null)}
          {radio("app", t("translations.new.app"), t("translations.new.app_hint"), (
            <select aria-label={t("translations.new.app")} value={appLanguage} onChange={(e) => { setAppLanguage(e.target.value); setStart("app"); }}>
              {APP_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          ))}
          {radio("pack", t("translations.new.pack"), packs.length === 0 ? t("translations.new.pack_none") : undefined, (
            <select aria-label={t("translations.new.pack")} value={packId} disabled={packs.length === 0} onChange={(e) => { setPackId(e.target.value); setStart("pack"); }}>
              {packs.map((p) => <option key={p.id} value={p.id}>{t("translations.new.pack_option", { label: p.label, percent: p.percent })}</option>)}
            </select>
          ), packs.length === 0)}
          {radio("file", t("translations.new.file"), file ? file.fileName : t("translations.new.file_hint"), (
            <button type="button" className="btn-small" onClick={() => fileRef.current?.click()}>{t("translations.new.choose")}</button>
          ))}
          {replaces && <p className="tr-dialog-note">{t("translations.new.replaces", { code: canonical, name: replaces })}</p>}
          {error && <p role="alert" className="tr-dialog-note bad">{hubErrorText(error)}</p>}
          <div className="confirm-modal-actions">
            <button type="button" className="btn-secondary" onClick={onCancel}>{t("modal.cancel")}</button>
            <button type="button" className="btn-primary" disabled={!ready || busy} onClick={() => void open()}>{t("translations.new.open")}</button>
          </div>
          <input ref={fileRef} type="file" accept=".wavvonlang,.json,application/json,application/zip" hidden onChange={onFile} aria-label={t("translations.new.file")} />
        </div>
      </FocusTrap>
    </div>
  );
}
