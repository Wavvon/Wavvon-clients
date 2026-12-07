import { forwardRef, useRef } from "react";
import { segments } from "../../languages/translationModel";

interface Props {
  value: string;
  label: string;
  invalid: boolean;
  /** Placeholder names the English does not have: underlined while typing. */
  wrong: Set<string>;
  onChange: (value: string) => void;
}

/** The translation box. A placeholder the English lacks is underlined by a
 *  mirror under the text: a textarea cannot style a part of its own content. */
export const TranslationField = forwardRef<HTMLTextAreaElement, Props>(function TranslationField({ value, label, invalid, wrong, onChange }, ref) {
  const mirror = useRef<HTMLDivElement>(null);
  const mirrored = wrong.size > 0;
  return (
    <div className={`tr-field${invalid ? " invalid" : ""}`}>
      {mirrored && (
        <div className="tr-field-mirror" ref={mirror} aria-hidden="true">
          {segments(value, wrong).map((s, i) => (s.mark ? <span key={i} className="tr-wrong">{s.text}</span> : s.text))}
          {"\n"}
        </div>
      )}
      <textarea
        ref={ref}
        className={mirrored ? "tr-mirrored" : undefined}
        aria-label={label}
        aria-invalid={invalid}
        value={value}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => { if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop; }}
      />
    </div>
  );
});
