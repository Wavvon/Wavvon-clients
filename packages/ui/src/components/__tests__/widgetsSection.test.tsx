// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { WidgetsSection } from "../admin/widgets/WidgetsSection";
import { HubVisibilityPage } from "../admin/HubVisibilityPage";
import { newWidgetInput, toInput } from "../admin/widgets/widgetModel";
import type { SavedWidget, WidgetActions } from "../admin/widgets/widgetModel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const widget = (id: string, name: string): SavedWidget => ({ ...newWidgetInput(name), id, created_at: 1, updated_at: 1 });

function fakeActions(initial: SavedWidget[], layout = true) {
  let list = initial;
  const actions: WidgetActions = {
    list: vi.fn(async () => list),
    create: vi.fn(async (input) => { const w = { ...toInput(input), id: `n${list.length}`, created_at: 2, updated_at: 2 }; list = [...list, w]; return w; }),
    update: vi.fn(async (id, input) => ({ ...toInput(input), id, created_at: 1, updated_at: 3 })),
    remove: vi.fn(async () => {}),
    preview: vi.fn(async () => "<html></html>"),
    layout,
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

function typeInto(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  act(() => { setter.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
}

const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement;
const rows = () => [...host.querySelectorAll(".wg-row")];
const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
const settle = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0); }); };
const modal = () => host.querySelector(".wg-modal");
const nameInput = () => host.querySelector("#wg-name") as HTMLInputElement;
const openRow = (i: number) => click(rows()[i].querySelector(".wg-name-button")!);

describe("WidgetsSection: the list", () => {
  it("lists the hub's widgets with the note under the name and no editor open", async () => {
    await mount(fakeActions([{ ...widget("a", "Siti"), note: "For the forum" }, widget("b", "Blog")]));
    expect(rows().map((r) => r.querySelector(".wg-name-button")?.textContent)).toEqual(["Siti", "Blog"]);
    expect(rows()[0].querySelector(".wg-row-note")?.textContent).toBe("For the forum");
    expect(rows()[1].querySelector(".wg-row-note")).toBeNull();
    expect(host.querySelector(".wg-col-changed")).toBeNull();
    expect(modal()).toBeNull();
    expect(host.querySelector("h2")?.textContent).toBe("hub.admin.widgets.heading");
  });

  it("filters the list by name and by note", async () => {
    await mount(fakeActions([widget("a", "Siti"), { ...widget("b", "Blog"), note: "sidebar" }]));
    typeInto(host.querySelector(".wg-search") as HTMLInputElement, "blo");
    expect(rows()).toHaveLength(1);
    typeInto(host.querySelector(".wg-search") as HTMLInputElement, "SIDE");
    expect(rows()).toHaveLength(1);
  });

  it("shows an empty state with the new-widget button", async () => {
    await mount(fakeActions([]));
    expect(rows()).toHaveLength(0);
    expect(host.querySelector(".wg-empty")).not.toBeNull();
  });

  it("duplicates a widget straight away", async () => {
    const actions = fakeActions([widget("a", "Siti")]);
    await mount(actions);
    click(rows()[0].querySelector(".wg-more")!);
    await act(async () => { [...host.querySelectorAll("[role=menuitem]")].find((e) => e.textContent === "hub.admin.widgets.duplicate")!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(actions.create).toHaveBeenCalledOnce();
    expect(rows()).toHaveLength(2);
  });
});

describe("WidgetsSection: the editor dialog", () => {
  it("opens a widget in a dialog and saves the draft whole", async () => {
    const actions = fakeActions([{ ...widget("a", "Siti"), width: 320, height: 240 }]);
    await mount(actions);
    openRow(0);
    expect(modal()).not.toBeNull();
    expect(host.querySelector(".wg-code")?.textContent).toContain('width="320" height="240"');
    const save = () => button("settings.draft.save");
    expect(save().disabled).toBe(true);
    const width = host.querySelector('input[aria-label="hub.admin.widgets.width"]') as HTMLInputElement;
    typeInto(width, "500");
    act(() => { width.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    expect(save().disabled).toBe(false);
    await act(async () => { save().dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(actions.update).toHaveBeenCalledWith("a", { ...toInput(widget("a", "Siti")), width: 500 });
    expect(modal()).toBeNull();
  });

  it("creates a new widget only on Save, and has no code to paste before", async () => {
    const actions = fakeActions([]);
    await mount(actions);
    click(button("hub.admin.widgets.new"));
    expect(modal()).not.toBeNull();
    expect(actions.create).not.toHaveBeenCalled();
    expect(host.querySelector(".wg-code")).toBeNull();
    await act(async () => { button("settings.draft.save").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(actions.create).toHaveBeenCalledOnce();
    expect(rows()).toHaveLength(1);
    expect(modal()).toBeNull();
  });

  it("closes at once when nothing changed, and asks first when something did", async () => {
    await mount(fakeActions([widget("a", "Siti")]));
    openRow(0);
    click(button("settings.draft.cancel"));
    await settle();
    expect(modal()).toBeNull();
    openRow(0);
    typeInto(nameInput(), "Edited");
    click(button("settings.draft.cancel"));
    await settle();
    expect(modal()).not.toBeNull();
    click(button("modal.cancel"));
    await settle();
    expect(nameInput().value).toBe("Edited");
    click(button("settings.draft.cancel"));
    await settle();
    click(button("hub.admin.widgets.discard_confirm"));
    await settle();
    expect(modal()).toBeNull();
  });

  it("keeps the note in the editor and sends it", async () => {
    const actions = fakeActions([widget("a", "Siti")]);
    await mount(actions);
    openRow(0);
    typeInto(host.querySelector("#wg-note") as HTMLTextAreaElement, "For the blog sidebar");
    await act(async () => { button("settings.draft.save").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(vi.mocked(actions.update).mock.calls[0][1].note).toBe("For the blog sidebar");
  });

  it("asks the hub to render the draft, debounced", async () => {
    const actions = fakeActions([widget("a", "Siti")]);
    await mount(actions);
    openRow(0);
    expect(actions.preview).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(actions.preview).toHaveBeenCalledTimes(1);
    typeInto(nameInput(), "A");
    typeInto(nameInput(), "Ab");
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(actions.preview).toHaveBeenCalledTimes(2);
    expect(vi.mocked(actions.preview).mock.calls[1][0].name).toBe("Ab");
  });

  it("shows the preview in an iframe that can run no scripts", async () => {
    await mount(fakeActions([widget("a", "Siti")]));
    openRow(0);
    expect(host.querySelector("iframe")!.getAttribute("sandbox")).toBe("allow-same-origin");
  });

  it("puts one pencil per part on the preview; a popover holds its label and its position", async () => {
    const actions = fakeActions([widget("a", "Siti")]);
    await mount(actions);
    openRow(0);
    const pens = [...host.querySelectorAll(".wg-stage .wg-pen")];
    expect(pens.map((p) => p.getAttribute("aria-label"))).toEqual(["hub.admin.widgets.edit_header", "hub.admin.widgets.edit_who", "hub.admin.widgets.edit_button"]);
    click(pens[0]);
    const label = host.querySelector(".wg-popover input[type=text]") as HTMLInputElement;
    expect(label.placeholder).toBe("online");
    typeInto(label, "peons");
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(vi.mocked(actions.preview).mock.calls.at(-1)![0].online_label).toBe("peons");
  });

  it("moves a part down from its popover and sends the order", async () => {
    const actions = fakeActions([widget("a", "Siti")]);
    await mount(actions);
    openRow(0);
    click(host.querySelectorAll(".wg-stage .wg-pen")[0]);
    expect(button("hub.admin.widgets.move_up").disabled).toBe(true);
    click(button("hub.admin.widgets.move_down"));
    await act(async () => { button("settings.draft.save").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(vi.mocked(actions.update).mock.calls[0][1].order).toEqual(["who", "header", "button"]);
  });

  it("on a hub without hub.widgets.layout, disables the layout with the reason and sends none of it", async () => {
    const actions = fakeActions([widget("a", "Siti")], false);
    await mount(actions);
    openRow(0);
    const align = host.querySelector('[role=radiogroup][aria-label="hub.admin.widgets.align"]')!;
    expect(align.getAttribute("title")).toBe("hub.admin.widgets.layout_unsupported");
    expect([...align.querySelectorAll("button")].every((b) => b.disabled)).toBe(true);
    expect((host.querySelector("#wg-note") as HTMLTextAreaElement).disabled).toBe(true);
    typeInto(nameInput(), "Renamed");
    await act(async () => { button("settings.draft.save").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const sent = vi.mocked(actions.update).mock.calls[0][1];
    expect(sent.name).toBe("Renamed");
    expect("order" in sent).toBe(false);
    expect("note" in sent).toBe(false);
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
