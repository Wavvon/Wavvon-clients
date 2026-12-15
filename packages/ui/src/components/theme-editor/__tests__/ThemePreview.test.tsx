// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { COLOR_ROLES } from "../../../themes/themeRoles";
import { dottedRule, PART_IDS, PLACES, roleUsage, rolesOfPart } from "../previewPlaces";
import { ThemePreview } from "../ThemePreview";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeAll(async () => { await initI18n("en"); });
beforeEach(async () => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => {
    root.render(<I18nextProvider i18n={i18n}><ThemePreview vars={{ "--accent": "#5b8def" }} scheme="dark" chips={<button>chip</button>} /></I18nextProvider>);
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const stage = () => host.querySelector(".te-stage")!;

describe("the preview", () => {
  it("draws every part of the client as a button with its label", () => {
    for (const id of PART_IDS) {
      const part = stage().querySelector<HTMLElement>(`[data-part="${id}"]`);
      expect(part, id).not.toBeNull();
      expect(part!.getAttribute("role")).toBe("button");
      expect(part!.dataset.label).toBeTruthy();
    }
  });

  it("makes what is inside a part inert, so a click lands on the part", () => {
    expect(stage().querySelectorAll("[data-part] > .te-part-inner[inert]").length).toBe(PART_IDS.length);
  });

  it("sets the theme's variables on the stage only", () => {
    expect((stage() as HTMLElement).style.getPropertyValue("--accent")).toBe("#5b8def");
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe("");
  });

  it("every place the usage table names is really in the drawing", () => {
    for (const p of PLACES) expect(stage().querySelectorAll(p.selector).length, p.selector).toBeGreaterThan(0);
  });
});

describe("role usage", () => {
  it("counts the places a role is drawn in, summing the matches of each", () => {
    const usage = roleUsage(stage());
    const expected = PLACES.filter((p) => p.roles.includes("--accent")).reduce((n, p) => n + stage().querySelectorAll(p.selector).length, 0);
    expect(usage.get("--accent")).toBe(expected);
    expect(expected).toBeGreaterThan(3);
    expect(usage.get("--text")!).toBeGreaterThan(usage.get("--warning")!);
  });

  it("the roles drawn nowhere in the preview are the hover, popup, overlay and profile-only ones", () => {
    const usage = roleUsage(stage());
    const unused = COLOR_ROLES.filter((r) => !usage.get(r));
    expect(unused.sort()).toEqual(["--accent-hover", "--bg-elevated", "--danger-bg", "--danger-hover", "--distrusted", "--info", "--info-hover", "--overlay", "--ring", "--status-dnd", "--trusted"]);
  });

  it("lists a part's roles in the order they first appear, once each", () => {
    const roles = rolesOfPart(stage(), "event");
    expect(roles).toEqual(["--surface", "--border", "--accent", "--text-muted", "--accent-text", "--text"]);
    expect(rolesOfPart(stage(), "members")).toContain("--status-online");
  });

  it("dots every place of a role, and nothing for a role with none", () => {
    const rule = dottedRule("--accent");
    expect(rule).toContain(".hub-tab.active");
    expect(rule).toContain(".composer-send");
    expect(rule).toContain("dotted");
    expect(dottedRule("--overlay")).toBe("");
  });
});
