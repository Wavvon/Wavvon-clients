// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { WidgetsSection } from "../admin/widgets/WidgetsSection";
import { DraftFlashContext, DraftProvider, useDraftRegistry } from "../settings/SettingsDraft";
import { HubVisibilityPage } from "../admin/HubVisibilityPage";
import { newWidgetInput, toInput } from "../admin/widgets/widgetModel";
import type { SavedWidget, WidgetActions } from "../admin/widgets/widgetModel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const widget = (id: string, name: string): SavedWidget => ({ ...newWidgetInput(name, "it"), id, created_at: 1, updated_at: 1 });

function fakeActions(initial: SavedWidget[]) {
  let list = initial;
  const actions: WidgetActions = {
    list: vi.fn(async () => list),
    create: vi.fn(async (input) => { const w = { ...input, id: `n${list.length}`, created_at: 2, updated_at: 2 }; list = [...list, w]; return w; }),
    update: vi.fn(async (id, input) => ({ ...input, id, created_at: 1, updated_at: 3 })),
    remove: vi.fn(async () => {}),
    preview: vi.fn(async () => "<html></html>"),
  };
  return actions;
}

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

async function mount(actions: WidgetActions) {
  await act(async () => {
    root.render(<WidgetsSection hubUrl="https://hub.example" actions={actions} invites={[]} voiceRooms={[]} />);
  });
}

function typeInto(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => { setter.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
}

const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement;
const rows = () => [...host.querySelectorAll(".wg-row")];
const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });

describe("WidgetsSection", () => {
  it("lists the hub's widgets and marks the selected one", async () => {
    await mount(fakeActions([widget("a", "Siti"), widget("b", "Blog")]));
    expect(rows().map((r) => r.querySelector(".wg-name-button")?.textContent)).toEqual(["Siti", "Blog"]);
    expect(rows()[0].getAttribute("aria-current")).toBe("true");
    expect(rows()[1].getAttribute("aria-current")).toBeNull();
    expect(host.querySelector("h2")?.textContent).toBe("hub.admin.widgets.heading");
  });

  it("filters the list by name", async () => {
    await mount(fakeActions([widget("a", "Siti"), widget("b", "Blog")]));
    typeInto(host.querySelector(".wg-search") as HTMLInputElement, "blo");
    expect(rows()).toHaveLength(1);
  });

  it("shows an empty state with the new-widget button, and no editor", async () => {
    await mount(fakeActions([]));
    expect(rows()).toHaveLength(0);
    expect(host.querySelector(".wg-empty")).not.toBeNull();
    expect(host.querySelector(".wg-work")).toBeNull();
  });

  it("creates a widget and selects it", async () => {
    const actions = fakeActions([widget("a", "Siti")]);
    await mount(actions);
    await act(async () => { button("hub.admin.widgets.new").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(actions.create).toHaveBeenCalledOnce();
    expect(rows()).toHaveLength(2);
    expect(rows()[1].getAttribute("aria-current")).toBe("true");
  });

  it("keeps an edit as a draft with a change count, and Cancel puts the saved widget back", async () => {
    await mount(fakeActions([widget("a", "Siti")]));
    expect(host.querySelector(".wg-savebar")).toBeNull();
    typeInto(host.querySelector("#wg-name") as HTMLInputElement, "Altro");
    expect(host.querySelector(".wg-savebar")).not.toBeNull();
    click(button("settings.draft.cancel"));
    expect((host.querySelector("#wg-name") as HTMLInputElement).value).toBe("Siti");
    expect(host.querySelector(".wg-savebar")).toBeNull();
  });

  it("builds the embed code from the saved widget, not the draft, and saves the draft whole", async () => {
    const actions = fakeActions([{ ...widget("a", "Siti"), width: 320, height: 240 }]);
    await mount(actions);
    const code = () => host.querySelector(".wg-code")?.textContent;
    expect(code()).toContain('width="320" height="240"');
    const width = host.querySelector('input[aria-label="hub.admin.widgets.width"]') as HTMLInputElement;
    typeInto(width, "500");
    act(() => { width.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    expect(host.querySelector(".wg-savebar")).not.toBeNull();
    expect(code()).toContain('width="320"');
    await act(async () => { button("settings.draft.save").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(actions.update).toHaveBeenCalledWith("a", { ...toInput(widget("a", "Siti")), width: 500 });
    expect(code()).toContain('width="500"');
    expect(host.querySelector(".wg-savebar")).toBeNull();
  });

  it("asks the hub to render the draft, debounced", async () => {
    const actions = fakeActions([widget("a", "Siti")]);
    await mount(actions);
    expect(actions.preview).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(actions.preview).toHaveBeenCalledTimes(1);
    typeInto(host.querySelector("#wg-name") as HTMLInputElement, "A");
    typeInto(host.querySelector("#wg-name") as HTMLInputElement, "Ab");
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(actions.preview).toHaveBeenCalledTimes(2);
    expect(vi.mocked(actions.preview).mock.calls[1][0].name).toBe("Ab");
  });

  it("shows the preview in an iframe that can run no scripts", async () => {
    await mount(fakeActions([widget("a", "Siti")]));
    const frame = host.querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
  });

  it("puts one pencil per part inside the preview and opens its editor", async () => {
    await mount(fakeActions([widget("a", "Siti")]));
    const pens = [...host.querySelectorAll(".wg-stage .wg-pen")];
    expect(pens.map((p) => p.getAttribute("aria-label"))).toEqual(["hub.admin.widgets.edit_header", "hub.admin.widgets.edit_who", "hub.admin.widgets.edit_button"]);
    click(pens[1]);
    expect(host.querySelector(".wg-part.open")).not.toBeNull();
    expect(host.querySelector(".wg-popover select")).not.toBeNull();
  });
});

const dirtyOne = async (actions: WidgetActions) => {
  await mount(actions);
  typeInto(host.querySelector("#wg-name") as HTMLInputElement, "Edited");
};
const discardButton = () => button("hub.admin.widgets.discard_confirm");
const settle = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0); }); };

describe("a dirty draft is not discarded silently", () => {
  it("asks before another row is selected, keeps the draft on Cancel, drops it on confirm", async () => {
    await dirtyOne(fakeActions([widget("a", "Siti"), widget("b", "Blog")]));
    click(rows()[1].querySelector(".wg-name-button")!);
    await settle();
    expect(discardButton()).toBeDefined();
    expect(rows()[0].getAttribute("aria-current")).toBe("true");
    click(button("modal.cancel"));
    await settle();
    expect(rows()[0].getAttribute("aria-current")).toBe("true");
    expect((host.querySelector("#wg-name") as HTMLInputElement).value).toBe("Edited");
    click(rows()[1].querySelector(".wg-name-button")!);
    await settle();
    click(discardButton());
    await settle();
    expect(rows()[1].getAttribute("aria-current")).toBe("true");
    expect((host.querySelector("#wg-name") as HTMLInputElement).value).toBe("Blog");
  });

  it("asks before New widget and Duplicate, and creates nothing until confirmed", async () => {
    const actions = fakeActions([widget("a", "Siti")]);
    await dirtyOne(actions);
    click(button("hub.admin.widgets.new"));
    await settle();
    expect(actions.create).not.toHaveBeenCalled();
    click(button("modal.cancel"));
    await settle();
    expect(actions.create).not.toHaveBeenCalled();
    click(rows()[0].querySelector(".wg-more")!);
    click([...host.querySelectorAll("[role=menuitem]")].find((e) => e.textContent === "hub.admin.widgets.duplicate")!);
    await settle();
    expect(actions.create).not.toHaveBeenCalled();
    await act(async () => { discardButton().dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await settle();
    expect(actions.create).toHaveBeenCalledOnce();
  });

  it("does not ask when nothing is changed", async () => {
    await mount(fakeActions([widget("a", "Siti"), widget("b", "Blog")]));
    click(rows()[1].querySelector(".wg-name-button")!);
    await settle();
    expect(rows()[1].getAttribute("aria-current")).toBe("true");
  });
});

function Probe({ onRegistry }: { onRegistry: (r: ReturnType<typeof useDraftRegistry>) => void }) {
  const drafts = useDraftRegistry();
  const [actions] = useState(() => fakeActions([widget("a", "Siti")]));
  onRegistry(drafts);
  return (
    <DraftProvider value={drafts.register}>
      <DraftFlashContext.Provider value={drafts.state.flash}>
        <WidgetsSection hubUrl="https://hub.example" actions={actions} invites={[]} voiceRooms={[]} />
      </DraftFlashContext.Provider>
    </DraftProvider>
  );
}

describe("the page-wide leave guard", () => {
  it("refuses leaving while the widget is dirty, without a second shared save notice", async () => {
    let registry!: ReturnType<typeof useDraftRegistry>;
    await act(async () => { root.render(<Probe onRegistry={(r) => { registry = r; }} />); });
    expect(registry.refuseLeave()).toBe(false);
    typeInto(host.querySelector("#wg-name") as HTMLInputElement, "Edited");
    expect(registry.state.dirty).toBe(false);
    let refused = false;
    act(() => { refused = registry.refuseLeave(); });
    expect(refused).toBe(true);
    expect(host.querySelector(".wg-savebar")?.textContent).toContain("settings.draft.leave");
    click(button("settings.draft.cancel"));
    expect(registry.refuseLeave()).toBe(false);
  });
});

describe("HubVisibilityPage widgets without the capability", () => {
  it("shows the section disabled with the reason, not hidden", async () => {
    await act(async () => {
      root.render(<HubVisibilityPage hubUrl="https://hub.example" invites={[]} widgetReason="This hub is too old" />);
    });
    const locked = [...host.querySelectorAll(".vs-locked")].find((e) => e.textContent?.includes("This hub is too old"));
    expect(locked?.getAttribute("aria-disabled")).toBe("true");
    expect(locked?.textContent).toContain("hub.admin.visibility.widget");
  });
});
