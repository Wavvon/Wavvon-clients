// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@wavvon/i18n";
import { exportTheme, type ThemePackage } from "../../../themes/theme";
import { button, choose, click, labelled, mounter, pick, q, qa, type } from "../../translations/__tests__/helpers";
import { NewThemeDialog } from "../NewThemeDialog";

const m = mounter();
beforeAll(async () => { await initI18n("en"); });
beforeEach(m.setup);
afterEach(m.teardown);

const worn: ThemePackage = { manifest: { format: "wavvon.theme", version: 1, name: "Notte blu", colors: { dark: { "--accent": "#5b8def" } } }, files: {} };
const mine: ThemePackage = { manifest: { format: "wavvon.theme", version: 1, name: "Natale", colors: { light: { "--accent": "#c2185b" } } }, files: {} };

async function mount(props: Partial<React.ComponentProps<typeof NewThemeDialog>> = {}) {
  const onOpen = vi.fn();
  const onCancel = vi.fn();
  await m.render(
    <NewThemeDialog inUse={{ name: "Notte blu", source: { pkg: worn } }} own={[{ id: "n", name: "Natale", pkg: mine }]} onCancel={onCancel} onOpen={onOpen} {...props} />,
  );
  return { onOpen, onCancel };
}
const opened = (onOpen: ReturnType<typeof vi.fn>) => (onOpen.mock.calls[0] as [ThemePackage])[0];

describe("Nuovo tema", () => {
  it("asks for a name (not 'Il mio tema' forever), where to start from and the variants", async () => {
    await mount();
    expect(q<HTMLInputElement>('input[maxlength="48"]')!.value).toBe("My theme");
    expect(qa(".tr-start").map((r) => r.querySelector(".tr-start-text")!.firstChild!.textContent)).toEqual([
      "The theme you are using", "Dark or Light", "One of your themes", "A file",
    ]);
    expect(qa(".tr-start.on")).toHaveLength(1);
    expect(qa('.te-variant input[type="checkbox"]').every((c) => (c as HTMLInputElement).checked)).toBe(true);
    expect(button("Open the editor")).toBeTruthy();
    expect(button("Cancel")).toBeTruthy();
  });

  it("starts from the theme in use by default, under the typed name", async () => {
    const { onOpen } = await mount();
    await type(q<HTMLInputElement>('input[maxlength="48"]')!, "Notte rossa");
    await click(button("Open the editor"));
    const pkg = opened(onOpen);
    expect(pkg.manifest.name).toBe("Notte rossa");
    expect(pkg.manifest.colors.dark).toEqual({ "--accent": "#5b8def" });
    expect(pkg.manifest.colors.light).toEqual({});
  });

  it("starts from Dark or Light as they are, and only with the ticked variants", async () => {
    const { onOpen } = await mount();
    await choose(labelled("Dark or Light") as HTMLSelectElement, "light");
    await click(qa('.te-variant input')[0]);
    await click(button("Open the editor"));
    expect(opened(onOpen).manifest.colors).toEqual({ light: {} });
  });

  it("starts from one of the user's own themes", async () => {
    const { onOpen } = await mount();
    await choose(labelled("One of your themes") as HTMLSelectElement, "n");
    await click(button("Open the editor"));
    expect(opened(onOpen).manifest.colors.light).toEqual({ "--accent": "#c2185b" });
  });

  it("has no own theme to offer: the row is disabled with the reason", async () => {
    await mount({ own: [] });
    expect(qa(".tr-start.disabled")).toHaveLength(1);
    expect(q(".tr-start.disabled")!.textContent).toContain("You have no themes of your own yet.");
  });

  it("starts from a file, taking its name when none was typed, and refuses a broken file", async () => {
    const { onOpen } = await mount();
    await pick(labelled("A file") as HTMLInputElement, new File([new Uint8Array([1, 2, 3]) as BlobPart], "bad.wavvontheme"));
    expect(q("[role='alert']")).not.toBeNull();
    expect((button("Open the editor") as HTMLButtonElement).disabled).toBe(false);
    await click(qa('input[type="radio"]')[3]);
    expect((button("Open the editor") as HTMLButtonElement).disabled).toBe(true);
    await pick(labelled("A file") as HTMLInputElement, new File([exportTheme(mine) as BlobPart], "natale.wavvontheme"));
    expect(q<HTMLInputElement>('input[maxlength="48"]')!.value).toBe("Natale");
    await click(button("Open the editor"));
    expect(opened(onOpen).manifest.colors.light).toEqual({ "--accent": "#c2185b" });
  });

  it("cannot open with no variant ticked", async () => {
    await mount();
    for (const c of qa(".te-variant input")) await click(c);
    expect((button("Open the editor") as HTMLButtonElement).disabled).toBe(true);
  });

  it("Cancel leaves without opening", async () => {
    const { onCancel, onOpen } = await mount();
    await click(button("Cancel"));
    expect(onCancel).toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });
});
