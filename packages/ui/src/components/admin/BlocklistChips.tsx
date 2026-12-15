import { useState } from "react";
import { useTranslation } from "react-i18next";

export const BLOCKLIST_MAX = 200;
const URL_MAX = 512;

/** The blocklist holds hub URLs; a chip shows one without its scheme. */
export function blockLabel(url: string): string {
  return url.replace(/^https:\/\//, "");
}

/** Turns typed text into hub URLs the way the hub accepts them: a bare
 *  address gets https://, trailing slashes go, anything else is `invalid`. */
export function parseBlocklistInput(text: string): { urls: string[]; invalid: string[] } {
  const urls: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[\s,]+/)) {
    if (!raw.trim()) continue;
    if (/^https?:\/*$/i.test(raw.trim())) { invalid.push(raw); continue; }
    const s = raw.trim().replace(/\/+$/, "");
    const url = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    if (url.length > URL_MAX || !/^https?:\/\/[a-z0-9.-]+(:\d+)?([/?#]\S*)?$/i.test(url)) invalid.push(raw);
    else urls.push(url);
  }
  return { urls, invalid };
}

interface Props {
  id: string;
  value: string[];
  onChange: (next: string[]) => void;
}

/** Hub addresses as chips, each removable with ×; Enter or a comma turns the
 *  typed address into a chip. */
export function BlocklistChips({ id, value, onChange }: Props) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  function commit(input: string) {
    if (!input.trim()) { setText(""); return; }
    const { urls, invalid } = parseBlocklistInput(input);
    const next = [...value];
    for (const u of urls) if (!next.includes(u)) next.push(u);
    if (next.length > BLOCKLIST_MAX) {
      setProblem(t("hub.admin.links.other.blocked_max", { max: BLOCKLIST_MAX }));
      return;
    }
    setProblem(invalid.length > 0 ? t("hub.admin.links.other.blocked_invalid", { value: invalid.join(", ") }) : null);
    setText(invalid.join(" "));
    if (next.length !== value.length) onChange(next);
  }

  return (
    <div className="lk-chip-field">
      <div className="hce-chips">
        {value.map((u) => (
          <button
            key={u}
            type="button"
            className="hce-chip lk-chip-x"
            aria-label={t("hub.admin.links.other.blocked_remove", { hub: blockLabel(u) })}
            onClick={() => onChange(value.filter((x) => x !== u))}
          >
            {blockLabel(u)} <span aria-hidden="true">×</span>
          </button>
        ))}
        <input
          id={id}
          type="text"
          className="hce-chip-input"
          value={text}
          placeholder={t("hub.admin.links.other.blocked_placeholder")}
          onChange={(e) => {
            const v = e.target.value;
            if (v.includes(",")) commit(v); else setText(v);
          }}
          onBlur={() => commit(text)}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); commit(text); }
            else if (e.key === "Backspace" && !text && value.length > 0) onChange(value.slice(0, -1));
          }}
        />
      </div>
      {problem && <p className="vs-error" role="alert">{problem}</p>}
    </div>
  );
}
