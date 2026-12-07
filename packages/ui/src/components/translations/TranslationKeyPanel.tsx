import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { argNames, checkTranslation, ENGLISH, isLockedKey, sampleRender, type KeyContext } from "@wavvon/i18n";
import { LockIcon } from "../Icons";
import { applyFix, insertAt, segments, suggestFixes } from "../../languages/translationModel";
import { TranslationField } from "./TranslationField";

interface Props {
  langKey: string;
  context?: KeyContext;
  languageName: string;
  locale: string;
  text: string;
  index: number;
  total: number;
  /** "0.10" when the key was added after the release the pack was made for. */
  newSince: string | null;
  onText: (text: string) => void;
  onPrevious: () => void;
  onSaveDraft: () => void;
  onSaveNext: () => void;
}

/** The key being translated: the English with its placeholders marked, the field, the live check. */
export function TranslationKeyPanel({ langKey, context, languageName, locale, text, index, total, newSince, onText, onPrevious, onSaveDraft, onSaveNext }: Props) {
  const { t } = useTranslation();
  const field = useRef<HTMLTextAreaElement>(null);
  const english = ENGLISH[langKey];
  const locked = isLockedKey(langKey);
  const names = (argNames(english, "en") ?? "").split(",").filter(Boolean);
  const check = text === "" ? null : checkTranslation(langKey, text, locale);
  const fixes = check ? suggestFixes(check) : [];
  const sample = check?.parses ? sampleRender(langKey, text, locale) : null;
  const invalid = !!check && !check.valid;

  function insert(name: string) {
    const el = field.current;
    const at = insertAt(text, el?.selectionStart ?? text.length, el?.selectionEnd ?? text.length, `{${name}}`);
    onText(at.text);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at.caret, at.caret);
    });
  }

  return (
    <section className="tr-panel" aria-label={langKey}>
      <div className="tr-panel-head">
        <span className="tr-mono tr-panel-key">{langKey}</span>
        {newSince && <span className="tr-badge">{t("translations.panel.new_since", { version: newSince })}</span>}
        <span className="tr-panel-count">{t("translations.panel.position", { index: index + 1, total })}</span>
      </div>
      <div className="tr-block">
        <span className="tr-label">{t("translations.panel.english")}</span>
        <div className="tr-english">
          {segments(english).map((s, i) => (s.mark ? <span key={i} className="tr-ph">{s.text}</span> : s.text))}
        </div>
        {context?.note && <p className="tr-muted tr-context">{context.note}</p>}
      </div>
      {locked ? (
        <p className="tr-locked"><LockIcon size={14} />{t("translations.panel.locked")}</p>
      ) : (
        <div className="tr-block">
          <div className="tr-label-row">
            <span className="tr-label">{languageName}</span>
            {names.length > 0 && <span className="tr-insert-label">{t("translations.panel.insert")}</span>}
            {names.map((n) => (
              <button key={n} type="button" className="tr-insert" onClick={() => insert(n)}>{`{${n}}`}</button>
            ))}
          </div>
          <TranslationField ref={field} value={text} label={t("translations.panel.field")} invalid={invalid} wrong={new Set(check?.unknown ?? [])} onChange={onText} />
          {check && (
            <ul className="tr-check" aria-live="polite">
              {check.parses ? (
                <li className="ok">✓ {t("translations.check.ok")}</li>
              ) : (
                <li className="bad">✗ {t("translations.check.no_parse")}</li>
              )}
              {check.missing.map((name) => (
                <li key={`m-${name}`} className="bad">✗ {t("translations.check.missing", { name: `{${name}}` })}{context?.placeholders?.[name] && <span className="tr-muted"> · {context.placeholders[name]}</span>}</li>
              ))}
              {check.unknown.map((name) => {
                const fix = fixes.find((f) => f.from === name);
                return (
                  <li key={`u-${name}`} className="bad">
                    ✗ {t("translations.check.unknown", { name: `{${name}}` })}
                    {fix && (
                      <>
                        {" "}
                        <button type="button" className="tr-fix" onClick={() => onText(applyFix(text, fix))}>
                          {t("translations.check.did_you_mean", { name: `{${fix.to}}` })}
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
              {invalid && <li className="tr-check-note">{t("translations.check.dropped")}</li>}
            </ul>
          )}
          {sample && (
            <div className="tr-sample">
              <span className="tr-label">{t("translations.sample.title")}</span>
              <span className="tr-muted">
                {sample.values.map((v) => t("translations.sample.value", { name: v.name, value: v.value })).join(", ")}
                {sample.values.length > 0 && " → "}
                <span className="tr-sample-text">{sample.text}</span>
              </span>
            </div>
          )}
        </div>
      )}
      <div className="tr-actions">
        <button type="button" className="btn-small" disabled={index === 0} onClick={onPrevious}>‹ {t("translations.panel.previous")}</button>
        {!locked && <button type="button" className="btn-small" disabled={text === ""} onClick={() => onText("")}>{t("translations.panel.back_to_english")}</button>}
        <span className="tr-spacer" />
        {!locked && (
          <>
            <button type="button" className="btn-small" onClick={onSaveDraft}>{t("translations.panel.save_draft")}</button>
            <button type="button" className="btn-small primary" disabled={invalid} aria-describedby={invalid ? "tr-why" : undefined} onClick={onSaveNext}>
              {t("translations.panel.save_next")} ›
            </button>
          </>
        )}
      </div>
      {invalid && <span id="tr-why" className="tr-why">{t("translations.panel.fix_first")}</span>}
    </section>
  );
}
