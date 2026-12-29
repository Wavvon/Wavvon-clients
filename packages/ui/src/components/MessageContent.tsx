import React, { useMemo } from "react";
import { Marked } from "marked";
import DOMPurify from "dompurify";
import { nameAt } from "@wavvon/core";
import { roleAt, type MentionRole } from "../utils/roleMentions";

interface HubEmojiEntry { id: string; name: string; url: string; }

const ALLOWED_TAGS = [
  "b", "i", "em", "strong", "code", "pre", "a",
  "blockquote", "ul", "ol", "li", "p", "br",
];
const ALLOWED_ATTR = ["href", "target", "rel"];

// Guarded: DOMPurify is a no-op stub without a DOM (Node test envs import
// this module transitively through the @wavvon/ui barrel).
if (typeof DOMPurify.addHook === "function") {
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
  });
}

// .md-content keeps newlines (pre-wrap), so the "\n" marked puts between
// block elements rendered as blank lines: a list became one item every other
// line. Only newlines touching a block tag go; one inside a paragraph is a
// line break the author typed. Code text cannot match: its < and > are escaped.
const BLOCK_NEWLINES = /\n+(?=<\/?(?:p|ul|ol|li|blockquote|pre|h[1-6]|hr)\b)|(?<=<\/?(?:p|ul|ol|li|blockquote|pre|h[1-6]|hr)\b[^>]*>)\n+/g;

export function tidyBlockNewlines(html: string): string {
  return html.replace(BLOCK_NEWLINES, "").replace(/\n<\/code><\/pre>/g, "</code></pre>");
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// HTML in a message is text somebody typed, so it shows as typed; left as
// markup, the sanitizer dropped it and the words around it lost their meaning.
const markdown = new Marked({ renderer: { html: ({ text }) => escapeHtml(text) } });

function renderMarkdown(text: string): string {
  const raw = markdown.parse(text, { async: false }) as string;
  return DOMPurify.sanitize(tidyBlockNewlines(raw), { ALLOWED_TAGS, ALLOWED_ATTR });
}

// Emoji and mentions are added after DOMPurify, so the sanitizer never sees
// what they insert. That is deliberate — allowing `img` in ALLOWED_TAGS would
// also admit the `<img>` marked emits for `![](url)`, turning any message into
// a remote fetch from an arbitrary host. So the decoration works on the parsed
// tree, never on the HTML string: it only replaces text nodes, and builds what
// it inserts with DOM calls. The string splice it replaces also rewrote
// `:name:` and `@name` inside attribute values — a link's href — where the
// inserted markup broke the attribute open.
const TOKEN = /:([\w-]+):|@([\w.-]+)/g;

/** An emoji `src` is only ever an http(s) URL; anything else stays text. */
function emojiSrc(entry: HubEmojiEntry, hubBaseUrl: string): string | null {
  const src = hubBaseUrl ? `${hubBaseUrl}${entry.url}` : entry.url;
  try {
    const { protocol } = new URL(src, document.baseURI);
    return protocol === "http:" || protocol === "https:" ? src : null;
  } catch {
    return null;
  }
}

export function decorateMessageHtml(
  html: string,
  opts: {
    hubEmojiMap?: Map<string, HubEmojiEntry>;
    hubBaseUrl?: string;
    knownNames: Set<string>;
    myLower: string | null;
    /** Hub roles: `@name` of one is highlighted, and marked as yours if you hold it. */
    roles?: MentionRole[];
  },
): string {
  const roleNames = (opts.roles ?? []).map((r) => r.name);
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);

  for (const text of texts) {
    if (text.parentElement?.closest("code, pre")) continue;
    const data = text.data;
    const out = document.createDocumentFragment();
    let last = 0;
    for (const m of data.matchAll(TOKEN)) {
      if (m.index < last) continue;
      let node: Node | null = null;
      let end = m.index + m[0].length;
      if (m[1] !== undefined) {
        const entry = opts.hubEmojiMap?.get(m[1]);
        const src = entry ? emojiSrc(entry, opts.hubBaseUrl ?? "") : null;
        if (entry && src) {
          const img = document.createElement("img");
          img.setAttribute("src", src);
          img.setAttribute("alt", `:${entry.name}:`);
          img.setAttribute("title", `:${entry.name}:`);
          img.className = "inline-emoji";
          node = img;
        }
      } else {
        const lower = m[2].toLowerCase();
        // A member and a role may both fit: the longer name wins, as on the hub.
        const user = nameAt(data, m.index, opts.knownNames);
        const found = roleAt(data, m.index, roleNames);
        const role = found && (!user || found.length >= user.length) ? found : null;
        if (role) {
          const mine = opts.roles!.some((r) => r.name === role && r.mine);
          const span = document.createElement("span");
          span.className = "mention mention-role";
          if (mine) span.classList.add("mention-self");
          end = m.index + 1 + role.length;
          span.textContent = data.slice(m.index, end);
          node = span;
        } else if (lower === "everyone") {
          const span = document.createElement("span");
          span.className = "mention mention-role";
          span.textContent = m[0];
          node = span;
        } else if (user) {
          const span = document.createElement("span");
          span.className = opts.myLower === user.trim().toLowerCase() ? "mention mention-self" : "mention";
          end = m.index + 1 + user.length;
          span.textContent = data.slice(m.index, end);
          node = span;
        }
      }
      if (!node) continue;
      out.append(data.slice(last, m.index), node);
      last = end;
    }
    if (last === 0) continue;
    out.append(data.slice(last));
    text.replaceWith(out);
  }
  return tpl.innerHTML;
}

export function MessageContent({
  content,
  knownNames,
  myName,
  hubEmojiMap,
  hubBaseUrl,
  roles,
}: {
  content: string;
  knownNames: Set<string>;
  myName: string | null;
  hubEmojiMap?: Map<string, HubEmojiEntry>;
  hubBaseUrl?: string;
  roles?: MentionRole[];
}) {
  const myLower = myName?.toLowerCase() ?? null;

  const html = useMemo(
    // marked ends its output with a newline, and .md-content keeps newlines
    // (pre-wrap): untrimmed, every message carried an empty last line.
    () => decorateMessageHtml(renderMarkdown(content), { hubEmojiMap, hubBaseUrl, knownNames, myLower, roles }).trim(),
    [content, hubEmojiMap, hubBaseUrl, knownNames, myLower, roles],
  );

  return (
    <span
      className="md-content"
      // eslint-disable-next-line react/no-danger -- marked output through DOMPurify; emoji and mentions are added as DOM nodes on text only, see decorateMessageHtml.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
