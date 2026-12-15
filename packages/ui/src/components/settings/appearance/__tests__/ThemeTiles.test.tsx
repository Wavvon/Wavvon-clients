// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@wavvon/i18n";
import { button, click, labelled, mounter, q, qa } from "../../../translations/__tests__/helpers";
import { ThemeTiles, type TileTheme } from "../ThemeTiles";

const m = mounter();
beforeAll(async () => { await initI18n("en"); });
beforeEach(m.setup);
afterEach(m.teardown);

const colors = { rail: "#081028", side: "#13204a", main: "#0b1530" };
const tiles: TileTheme[] = [
  { id: "dark", name: "Dark", colors },
  { id: "light", name: "Light", colors },
  { id: "mine", name: "Notte blu", colors, inUse: true, editable: true },
  { id: "other", name: "Natale", colors, editable: true },
];

async function mount(over: Partial<React.ComponentProps<typeof ThemeTiles>> = {}) {
  const props = { onPick: vi.fn(), onEdit: vi.fn(), menu: vi.fn(() => [{ label: "Duplicate", onSelect: vi.fn() }]), onNew: vi.fn() };
  await m.render(<ThemeTiles tiles={tiles} {...props} {...over} />);
  return props;
}

describe("theme tiles", () => {
  it("draws each theme as three panes with its name, and says which is in use", async () => {
    await mount();
    expect(qa(".theme-tile")).toHaveLength(4);
    expect(qa(".theme-tile-preview")[0].children).toHaveLength(3);
    expect(qa(".theme-tile.selected")).toHaveLength(1);
    expect(q(".theme-tile.selected")!.textContent).toContain("Notte bluin use");
  });

  it("Dark and Light are not editable: no pencil, no menu", async () => {
    await mount();
    const dark = qa(".theme-tile")[0];
    expect(dark.querySelector(".theme-tile-pen")).toBeNull();
    expect(dark.querySelector(".wg-more")).toBeNull();
    expect(qa(".theme-tile-pen")).toHaveLength(2);
    expect(qa(".wg-more")).toHaveLength(2);
  });

  it("the pencil edits that theme, and picking the tile wears it", async () => {
    const p = await mount();
    await click(labelled("Edit Natale"));
    expect(p.onEdit).toHaveBeenCalledWith("other");
    await click(qa(".theme-tile-pick")[1]);
    expect(p.onPick).toHaveBeenCalledWith("light");
  });

  it("the ⋯ menu offers what the page gives it for that theme", async () => {
    const p = await mount();
    await click(labelled("More actions for Natale"));
    expect(p.menu).toHaveBeenCalledWith("other");
    expect(qa('[role="menuitem"]').map((i) => i.textContent)).toEqual(["Duplicate"]);
  });

  it("+ New theme asks for a new theme", async () => {
    const p = await mount();
    await click(button("+ New theme"));
    expect(p.onNew).toHaveBeenCalled();
  });

  it("without onPick the previews are plain pictures (the hub's collection)", async () => {
    await mount({ onPick: undefined });
    expect(qa("button.theme-tile-pick")).toHaveLength(0);
    expect(qa(".theme-tile-pick")).toHaveLength(4);
  });
});
