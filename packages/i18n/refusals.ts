import registry from "./refusal-codes.json";

/**
 * The hub's refusals by fixed code (Wavvon-server `crates/hub/refusal-codes.json`,
 * synced by `scripts/sync-refusal-codes.mjs`). A client usually holds a refusal
 * only as text, so the code is found by matching the text against the
 * templates, which also names the refusals of hubs older than the codes.
 */
interface Entry {
  code: string;
  template: string;
}

interface Compiled {
  code: string;
  re: RegExp;
  weight: number;
}

let compiled: Compiled[] | null = null;

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function table(): Compiled[] {
  if (!compiled) {
    compiled = (registry as Entry[]).map((e) => ({
      code: e.code,
      re: new RegExp(`^${e.template.split("{}").map(escape).join("([\\s\\S]*?)")}$`),
      weight: e.template.replace(/\{\}/g, "").length,
    }));
  }
  return compiled;
}

/** The refusal a hub's text is, with the values that filled its template; null for text no refusal has. */
export function refusalOf(text: string): { code: string; args: string[] } | null {
  let best: { code: string; args: string[]; weight: number } | null = null;
  for (const c of table()) {
    if (best && c.weight <= best.weight) continue;
    const m = c.re.exec(text);
    if (m) best = { code: c.code, args: m.slice(1), weight: c.weight };
  }
  return best && { code: best.code, args: best.args };
}
