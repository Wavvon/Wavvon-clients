import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { loadTheme, type Scheme, type ThemePackage } from "../../themes/theme";
import { baseTokens } from "../../themes/previewVars";
import { buildSeed, type SeedSource } from "../../themes/themeSeed";
import { FocusTrap } from "../FocusTrap";
import { MODE_LABEL, VARIANT_LABEL } from "./themeLabels";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

type Start = "current" | "builtin" | "own" | "file";

export interface OwnTheme {
  id: string;
  name: string;
  pkg: ThemePackage;
}

interface Props {
  /** "Il tema che stai usando": the theme worn, or the hub's theme in use on
   *  the hub side. Null when there is none: the option shows disabled. */
  inUse: { name: string; source: SeedSource } | null;
  /** Hub side: "the hub's theme" and why it is unavailable, in place of the
   *  user's own wording. */
  currentLabel?: string;
  currentNone?: string;
  /** "Un tuo tema": the user's own themes. */
  own: OwnTheme[];
  onCancel: () => void;
  onOpen: (pkg: ThemePackage) => void;
}

const message = (e: unknown) => (errorText(e));

/** "Nuovo tema": a name, what to start from and which variants, then the editor. */
export function NewThemeDialog({ inUse, currentLabel, currentNone, own, onCancel, onOpen }: Props) {
  const { t } = useTranslation();
  const defaultName = t("settings.theme.new_name");
  const [name, setName] = useState(defaultName);
  const [named, setNamed] = useState(false);
  const [start, setStart] = useState<Start>(inUse ? "current" : "builtin");
  const [builtin, setBuiltin] = useState<Scheme>("dark");
  const [ownId, setOwnId] = useState(own[0]?.id ?? "");
  const [file, setFile] = useState<{ fileName: string; pkg: ThemePackage } | null>(null);
  const [variants, setVariants] = useState<Record<Scheme, boolean>>({ dark: true, light: true });
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useCloseOnEscape(onCancel);

  const trimmed = name.trim();
  const ready = trimmed.length > 0 && trimmed.length <= 48 && (variants.dark || variants.light) && (start !== "file" || file !== null) && (start !== "own" || ownId !== "");

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    try {
      const pkg = loadTheme(new Uint8Array(await picked.arrayBuffer()));
      setFile({ fileName: picked.name, pkg });
      setStart("file");
      setError(null);
      if (!named) setName(pkg.manifest.name);
    } catch (err) {
      setFile(null);
      setError(message(err));
    }
  }

  function open() {
    if (!ready) return;
    const from: SeedSource =
      start === "current" && inUse ? inUse.source
      : start === "builtin" ? { builtin }
      : start === "own" ? { pkg: own.find((o) => o.id === ownId)!.pkg }
      : { pkg: file!.pkg };
    onOpen(buildSeed({ name: trimmed, from, variants }, baseTokens));
  }

  const radio = (id: Start, title: string, hint: string | undefined, control: React.ReactNode, disabled?: boolean) => (
    <label className={`tr-start${start === id ? " on" : ""}${disabled ? " disabled" : ""}`}>
      <input type="radio" name="te-start" checked={start === id} disabled={disabled} onChange={() => setStart(id)} />
      <span className="tr-start-text">{title}{hint && <span className="tr-hint">{hint}</span>}</span>
      {control}
    </label>
  );

  return (
    <div className="modal-overlay" onClick={onCancel} role="dialog" aria-modal="true" aria-label={t("themeeditor.new.title")}>
      <FocusTrap>
        <div className="modal tr-dialog" onClick={(e) => e.stopPropagation()}>
          <h3>{t("themeeditor.new.title")}</h3>
          <label className="tr-dialog-field">
            <span className="tr-label">{t("themeeditor.new.name")}</span>
            <input value={name} maxLength={48} onChange={(e) => { setName(e.target.value); setNamed(true); }} />
          </label>
          <span className="tr-label">{t("themeeditor.new.start")}</span>
          {radio("current", currentLabel ?? t("themeeditor.new.current"), inUse ? inUse.name : currentNone, null, !inUse)}
          {radio("builtin", t("themeeditor.new.builtin"), t("themeeditor.new.builtin_hint"), (
            <select aria-label={t("themeeditor.new.builtin")} value={builtin} onChange={(e) => { setBuiltin(e.target.value as Scheme); setStart("builtin"); }}>
              <option value="dark">{t(MODE_LABEL.dark)}</option>
              <option value="light">{t(MODE_LABEL.light)}</option>
            </select>
          ))}
          {radio("own", t("themeeditor.new.own"), own.length === 0 ? t("themeeditor.new.own_none") : undefined, (
            <select aria-label={t("themeeditor.new.own")} value={ownId} disabled={own.length === 0} onChange={(e) => { setOwnId(e.target.value); setStart("own"); }}>
              {own.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          ), own.length === 0)}
          {radio("file", t("themeeditor.new.file"), file ? file.fileName : t("themeeditor.new.file_hint"), (
            <button type="button" className="btn-small" onClick={() => fileRef.current?.click()}>{t("themeeditor.new.choose")}</button>
          ))}
          <span className="tr-label">{t("themeeditor.new.variants")}</span>
          <span className="te-variants">
            {(["dark", "light"] as const).map((s) => (
              <label key={s} className="te-variant">
                <input type="checkbox" checked={variants[s]} onChange={(e) => setVariants((v) => ({ ...v, [s]: e.target.checked }))} />
                {t(VARIANT_LABEL[s])}
              </label>
            ))}
          </span>
          {error && <p role="alert" className="tr-dialog-note bad">{hubErrorText(error)}</p>}
          <div className="confirm-modal-actions">
            <button type="button" className="btn-secondary" onClick={onCancel}>{t("modal.cancel")}</button>
            <button type="button" className="btn-primary" disabled={!ready} onClick={open}>{t("themeeditor.new.open")}</button>
          </div>
          <input ref={fileRef} type="file" accept=".wavvontheme,application/zip" hidden onChange={onFile} aria-label={t("themeeditor.new.file")} />
        </div>
      </FocusTrap>
    </div>
  );
}
