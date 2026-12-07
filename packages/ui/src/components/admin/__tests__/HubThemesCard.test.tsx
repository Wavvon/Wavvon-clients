// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@wavvon/i18n";
import { exportTheme, loadTheme, type ThemePackage } from "../../../themes/theme";
import type { HubThemeActions, HubThemeEntry } from "../../../themes/hubTheme";
import type { ThemeStore } from "../../../themes/themeStore";
import { button, click, labelled, mounter, q, qa, until } from "../../translations/__tests__/helpers";
import { HubThemeLanguagesPage } from "../HubThemeLanguagesPage";
import { HubThemesCard } from "../HubThemesCard";

const m = mounter();
beforeAll(async () => { await initI18n("en"); });
beforeEach(m.setup);
afterEach(m.teardown);

const pkg = (name: string): ThemePackage => ({ manifest: { format: "wavvon.theme", version: 1, name, colors: { dark: { "--accent": "#5b8def" } } }, files: {} });
const entry = (id: string, name: string, in_use = false): HubThemeEntry => ({ id, name, sha256: id.repeat(8), has_preview: false, in_use, uploaded_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" });
const store = { list: async () => [] } as unknown as ThemeStore;

function actions(list: HubThemeEntry[]) {
  const a = {
    list: vi.fn(async () => list),
    fetchPackage: vi.fn(async (id: string) => exportTheme(pkg(list.find((e) => e.id === id)!.name))),
    create: vi.fn(async () => list[0]),
    publish: vi.fn(async () => list[0]),
    use: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
  };
  return a satisfies HubThemeActions;
}

async function mount(a: HubThemeActions) {
  await m.render(<HubThemesCard actions={a} store={store} />);
  await until(() => qa(".theme-tile").length);
}
const openMenu = async (name: string) => { await click(labelled(`More actions for ${name}`)); };
const item = (label: string) => qa('[role="menuitem"]').find((i) => i.textContent === label)!;

describe("the hub's theme collection", () => {
  it("lists the themes as tiles with one in use, each with pencil and menu, and no install link", async () => {
    await mount(actions([entry("a", "Notte"), entry("b", "Natale", true)]));
    expect(qa(".theme-tile")).toHaveLength(2);
    expect(q(".theme-tile.selected")!.textContent).toContain("Natale");
    expect(qa(".theme-tile-pen")).toHaveLength(2);
    expect(button("+ New theme")).toBeTruthy();
    expect(qa("input[type=file]")).toHaveLength(0);
    expect(qa("button.theme-tile-pick")).toHaveLength(0);
  });

  it("Use makes another theme the one in use, and is not offered on the one in use", async () => {
    const a = actions([entry("a", "Notte"), entry("b", "Natale", true)]);
    await mount(a);
    await openMenu("Natale");
    expect(qa('[role="menuitem"]').map((i) => i.textContent)).not.toContain("Use");
    await click(document.body);
    await openMenu("Notte");
    await click(item("Use"));
    expect(a.use).toHaveBeenCalledWith("a");
  });

  it("Duplicate saves a copy under another name, not in use", async () => {
    const a = actions([entry("a", "Notte")]);
    await mount(a);
    await openMenu("Notte");
    await click(item("Duplicate"));
    await until(() => a.create.mock.calls.length);
    const bytes = (a.create.mock.calls[0] as unknown as [Uint8Array])[0];
    expect(loadTheme(bytes).manifest.name).toBe("Notte (copy)");
  });

  it("deleting asks first, and warns when it is the theme in use", async () => {
    const a = actions([entry("a", "Notte"), entry("b", "Natale", true)]);
    await mount(a);
    await openMenu("Natale");
    await click(item("Delete…"));
    expect(document.body.textContent).toContain("the hub is left with none");
    await click(button("Cancel"));
    expect(a.remove).not.toHaveBeenCalled();
    await openMenu("Natale");
    await click(item("Delete…"));
    await click(button("Delete"));
    expect(a.remove).toHaveBeenCalledWith("b");
  });

  it("deleting a theme not in use gives the plain question", async () => {
    const a = actions([entry("a", "Notte"), entry("b", "Natale", true)]);
    await mount(a);
    await openMenu("Notte");
    await click(item("Delete…"));
    expect(document.body.textContent).not.toContain("the hub is left with none");
    await click(button("Delete"));
    expect(a.remove).toHaveBeenCalledWith("a");
  });

  it("the pencil opens the editor on that theme, and the main button publishes back to it", async () => {
    const a = actions([entry("a", "Notte", true)]);
    await mount(a);
    await click(labelled("Edit Notte"));
    await until(() => q(".te-bar"));
    expect(q<HTMLInputElement>(".te-bar input")!.value).toBe("Notte");
    await click(button("Publish to the hub"));
    await until(() => a.publish.mock.calls.length);
    expect(a.publish.mock.calls[0][0]).toBe("a");
  });

  it("New theme asks for a name and a start, then publishing creates a new theme", async () => {
    const a = actions([entry("a", "Notte", true)]);
    await mount(a);
    await click(button("+ New theme"));
    await click(button("Open the editor"));
    await until(() => q(".te-bar"));
    await click(button("Publish to the hub"));
    await until(() => a.create.mock.calls.length);
    expect(a.publish).not.toHaveBeenCalled();
  });
});

describe("a hub without the capability", () => {
  it("shows the group disabled with the reason, never hidden", async () => {
    await m.render(<HubThemeLanguagesPage themeReason="This hub is too old" clientVersion="0" />);
    expect(document.body.textContent).toContain("Hub themes");
    expect(document.body.textContent).toContain("This hub is too old");
    expect(qa(".theme-tile")).toHaveLength(0);
  });
});
