import { marked, type Token } from "marked";

// Entities the lexer leaves escaped in code spans and some text tokens.
const ENTITY: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTITY[m] ?? m);

function walk(token: Token): string {
  const t = token as Token & { tokens?: Token[]; items?: Token[]; text?: string };
  if (t.type === "html") return t.text ?? "";
  if (t.type === "space" || t.type === "br" || t.type === "hr") return " ";
  if (Array.isArray(t.items)) return t.items.map(walk).join(" ");
  if (Array.isArray(t.tokens)) return t.tokens.map(walk).join("");
  return typeof t.text === "string" ? decode(t.text) : "";
}

/** A message as words, without its markdown: for places that show text
 *  plainly (search hits, reply quotes) and for screen-reader announcements,
 *  which otherwise read the markup aloud. */
export function markdownToPlain(source: string): string {
  try {
    return marked.lexer(source).map(walk).join(" ").replace(/\s+/g, " ").trim();
  } catch {
    return source;
  }
}
