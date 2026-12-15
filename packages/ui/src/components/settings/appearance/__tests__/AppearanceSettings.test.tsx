// @vitest-environment happy-dom
import { useState } from "react";
import { DEFAULT_STATUS_COLOURS } from "../../../../themes/statusColours";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@wavvon/i18n";
import type { StoredPackage } from "../../../../themes/packageStore";
import type { ThemeManifest } from "../../../../themes/theme";
import type { ThemesController } from "../../../../hooks/useThemes";
import { button, click, labelled, mounter, q, qa, settle } from "../../../translations/__tests__/helpers";
import { DraftProvider } from "../../SettingsDraft";
import { AppearanceSettings } from "../AppearanceSettings";

const m = mounter();
beforeAll(async () => { await initI18n("en"); });
beforeEach(m.setup);
afterEach(m.teardown);

type Stored = StoredPackage<ThemeManifest>;
const mine: Stored = { id: "mine", manifest: { format: "wavvon.theme", version: 1, name: "Notte blu", colors: { dark: { "--accent": "#5b8def" } } }, files: {} } as Stored;

function Harness({ initial, dirty }: { initial: Stored[]; dirty: (n: number) => void }) {
  const [list, setList] = useState(initial);
  const [activeId, setActiveId] = useState<string | null>(null);
  const controller = {
    themes: list,
    active: list.find((p) => p.id === activeId) ?? null,
    mode: "dark",
    systemDark: true,
    hubThemesOn: false,
    hubTheme: null,
    userLayout: {},
    soundVolume: 1,
    saveTheme: async (p: Stored) => { setList((l) => [...l.filter((x) => x.id !== p.id), p]); },
    remove: async (id: string) => { setList((l) => l.filter((x) => x.id !== id)); setActiveId((a) => (a === id ? null : a)); },
    select: (id: string | null) => setActiveId(id),
    setMode: vi.fn(),
    setHubThemesOn: vi.fn(),
    setUserLayout: vi.fn(),
    setSoundVolume: vi.fn(),
  } as unknown as ThemesController;
  return (
    <DraftProvider value={(_id, section) => dirty(section?.changes ?? 0)}>
      <AppearanceSettings themes={controller} clientVersion="0" statusColours={{ value: DEFAULT_STATUS_COLOURS, onChange: () => {} }} />
    </DraftProvider>
  );
}

describe("Appearance theme tiles", () => {
  it("saving from the editor wears the theme and leaves no unsaved change behind", async () => {
    const dirty = vi.fn();
    await m.render(<Harness initial={[mine]} dirty={dirty} />);
    await click(labelled("Edit Notte blu"));
    await settle();
    expect(q(".te-bar")).not.toBeNull();
    await click(button("Save and use"));
    await settle();
    expect(q(".te-bar")).toBeNull();
    expect(q(".theme-tile.selected")!.textContent).toContain("Notte blu");
    expect(dirty.mock.calls.at(-1)![0]).toBe(0);
  });

  it("deleting the theme in use warns, then returns to the built-in look", async () => {
    await m.render(<Harness initial={[mine]} dirty={() => {}} />);
    await click(labelled("Edit Notte blu"));
    await settle();
    await click(button("Save and use"));
    await settle();
    await click(labelled("More actions for Notte blu"));
    await click(qa('[role="menuitem"]').find((i) => i.textContent === "Delete…"));
    expect(document.body.textContent).toContain("It is the theme in use");
    await click(button("Delete"));
    await settle();
    expect(qa(".theme-tile")).toHaveLength(2);
    expect(q(".theme-tile.selected")!.textContent).toContain("Dark");
  });
});
