import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LockedGroup } from "../settings/LockedGroup";

describe("LockedGroup", () => {
  it("keeps the section's title and says why it is not usable", () => {
    const html = renderToStaticMarkup(<LockedGroup title="Directory" reason="The public directory is not available yet" />);
    expect(html).toContain("Directory");
    expect(html).toContain("The public directory is not available yet");
    expect(html).toContain('aria-disabled="true"');
  });
});
