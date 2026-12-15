import { describe, it, expect } from "vitest";
import { marked } from "marked";
import { tidyBlockNewlines } from "../MessageContent";

const renderMarkdown = (src: string) => tidyBlockNewlines(marked.parse(src, { async: false }) as string);

// .md-content is pre-wrap, so any newline left between block elements
// shows as a blank line.
describe("tidyBlockNewlines", () => {
  it("leaves no newline between block elements", () => {
    expect(renderMarkdown("One.\n\nTwo:\n\n- a\n- b\n\n> quote")).toBe(
      "<p>One.</p><p>Two:</p><ul><li>a</li><li>b</li></ul><blockquote><p>quote</p></blockquote>",
    );
  });

  it("keeps a line break typed inside a paragraph", () => {
    expect(renderMarkdown("**a**\n*b*")).toBe("<p><strong>a</strong>\n<em>b</em></p>");
  });

  it("keeps code lines and drops the code block's trailing newline", () => {
    expect(renderMarkdown("```\nx<y\n</p>\n```")).toBe("<pre><code>x&lt;y\n&lt;/p&gt;</code></pre>");
  });
});
