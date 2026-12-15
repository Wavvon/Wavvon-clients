import { describe, expect, it } from "vitest";
import {
  bindingTypes,
  canonical,
  conflictOf,
  defaultKeybindings,
  editsText,
  formatBinding,
  isReserved,
  parseOverrides,
  resolveKeybindings,
  serializeOverrides,
} from "./keybinds";
import { HeldKeys, matchAction } from "./useShortcuts";
import { KeyRecorder } from "./recorder";

function ev(code: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>> = {}) {
  return { code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods };
}

describe("bindings", () => {
  it("are the same keys whatever the order or the side of a modifier", () => {
    expect(canonical(["KeyK", "ControlRight"])).toEqual(["Control", "KeyK"]);
    expect(canonical(["KeyM", "ShiftLeft", "ControlLeft"])).toEqual(["Control", "Shift", "KeyM"]);
  });

  it("default to Cmd on a Mac and Ctrl elsewhere", () => {
    expect(defaultKeybindings(true).palette).toEqual(["Meta", "KeyP"]);
    expect(defaultKeybindings(false).palette).toEqual(["Control", "KeyP"]);
  });

  it("that type something are held back in a text field, the rest are not", () => {
    expect(bindingTypes(["Slash"])).toBe(true);
    expect(bindingTypes(["Shift", "KeyA"])).toBe(true);
    expect(bindingTypes(["Control", "KeyK"])).toBe(false);
    expect(bindingTypes(["F5"])).toBe(false);
    expect(bindingTypes(["MediaPlayPause"])).toBe(false);
  });

  it("that a text field answers itself are held back there too", () => {
    expect(editsText(["Control", "Shift", "KeyV"])).toBe(true);
    expect(editsText(["Meta", "KeyZ"])).toBe(true);
    expect(editsText(["Control", "KeyK"])).toBe(false);
  });

  it("the browser keeps are refused", () => {
    expect(isReserved(["Control", "KeyW"])).toBe(true);
    expect(isReserved(["Meta", "KeyT"])).toBe(true);
    expect(isReserved(["Control", "Shift", "KeyN"])).toBe(true);
    expect(isReserved(["Control", "KeyK"])).toBe(false);
    expect(isReserved(["KeyW"])).toBe(false);
  });

  it("already held by another action are found", () => {
    const b = defaultKeybindings(false);
    expect(conflictOf(b, ["KeyP", "Control"], "settings")).toBe("palette");
    expect(conflictOf(b, ["Control", "KeyP"], "palette")).toBeNull();
    expect(conflictOf(b, ["F7"], "palette")).toBeNull();
  });

  it("read as people name them", () => {
    expect(formatBinding(["Control", "Shift", "KeyM"], false)).toBe("Ctrl+Shift+M");
    expect(formatBinding(["Meta", "Slash"], true)).toBe("Cmd+/");
    expect(formatBinding(["Alt", "ArrowUp"], false)).toBe("Alt+↑");
    expect(formatBinding(null)).toBe("");
  });
});

describe("overrides", () => {
  it("replace a default, clear it, and survive a round trip", () => {
    const raw = serializeOverrides({ palette: ["F2"], mute: null });
    const b = resolveKeybindings(parseOverrides(raw), false);
    expect(b.palette).toEqual(["F2"]);
    expect(b.mute).toBeNull();
    expect(b.deafen).toEqual(["Control", "Shift", "KeyD"]);
  });

  it("ignore what is not a binding", () => {
    expect(parseOverrides("not json")).toEqual({});
    expect(parseOverrides(JSON.stringify({ palette: ["A", "B", "C", "D"], nope: ["F1"], mute: 3 }))).toEqual({});
  });
});

describe("matching", () => {
  const b = defaultKeybindings(false);

  function press(held: HeldKeys, code: string, mods = {}) {
    held.down(ev(code, mods));
    return matchAction(b, held.keys, code, false);
  }

  it("fires on exactly the keys held", () => {
    const held = new HeldKeys();
    held.down(ev("ControlLeft", { ctrlKey: true }));
    expect(press(held, "KeyK", { ctrlKey: true })).toBe("search_everywhere");
  });

  it("does not fire with an extra key down", () => {
    const held = new HeldKeys();
    held.down(ev("ControlLeft", { ctrlKey: true }));
    held.down(ev("ShiftLeft", { ctrlKey: true, shiftKey: true }));
    expect(press(held, "KeyK", { ctrlKey: true, shiftKey: true })).toBeNull();
  });

  it("drops a modifier released while the window was not looking", () => {
    const held = new HeldKeys();
    held.down(ev("ControlLeft", { ctrlKey: true }));
    expect(press(held, "Slash")).toBe("composer");
  });

  it("holds back a typing binding in a text field", () => {
    const held = new HeldKeys();
    held.down(ev("Slash"));
    expect(matchAction(b, held.keys, "Slash", true)).toBeNull();
    expect(matchAction(b, held.keys, "Slash", false)).toBe("composer");
  });

  it("matches three keys that are not modifiers", () => {
    const custom = { ...b, mute: ["KeyQ", "KeyW", "KeyE"] };
    const held = new HeldKeys();
    held.down(ev("KeyQ"));
    held.down(ev("KeyW"));
    held.down(ev("KeyE"));
    expect(matchAction(custom, held.keys, "KeyE", false)).toBe("mute");
  });
});

describe("recording", () => {
  it("takes the most keys held at once, settled on release", () => {
    const r = new KeyRecorder();
    expect(r.down(ev("ControlLeft", { ctrlKey: true }))).toBeNull();
    expect(r.down(ev("KeyJ", { ctrlKey: true }))).toBeNull();
    expect(r.up(ev("KeyJ", { ctrlKey: true }))).toBeNull();
    expect(r.up(ev("ControlLeft"))).toEqual({ kind: "binding", binding: ["Control", "KeyJ"] });
  });

  it("refuses four keys", () => {
    const r = new KeyRecorder();
    for (const c of ["KeyA", "KeyS", "KeyD", "KeyF"]) r.down(ev(c));
    for (const c of ["KeyA", "KeyS", "KeyD"]) r.up(ev(c));
    expect(r.up(ev("KeyF"))).toEqual({ kind: "too_many" });
  });

  it("cancels on Escape alone", () => {
    expect(new KeyRecorder().down(ev("Escape"))).toEqual({ kind: "cancel" });
  });
});
