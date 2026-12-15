// Rebindable app shortcuts (Wavvon-clients#727): one table of actions and
// their default bindings, read by both apps' keybind hooks, by the cheat sheet
// and by Settings → Keybinds, so what the sheet shows is what the keys do.
//
// A binding is one to three keys held together, named by physical key
// (`KeyboardEvent.code`), so keypad 1 and the 1 above the letters differ and a
// binding survives a change of keyboard layout. Left and right modifiers are
// one key: Ctrl is Ctrl whichever side is pressed.

export type KeyName = string;
export type Binding = KeyName[];

export const MAX_KEYS = 3;

export type KeybindAction =
  | "search_everywhere"
  | "palette"
  | "settings"
  | "cheatsheet"
  | "search"
  | "emoji"
  | "composer"
  | "mute"
  | "deafen"
  | "voice"
  | "channel_prev"
  | "channel_next"
  | "hub_prev"
  | "hub_next";

/** The user's changes: a binding, or null for an action they cleared. An
 *  action absent here has its default. */
export type KeybindOverrides = Partial<Record<KeybindAction, Binding | null>>;
export type Keybindings = Record<KeybindAction, Binding | null>;

/** The synced setting the overrides ride in (prefs blob, both apps). */
export const KEYBINDS_SETTING = "wavvon.keybinds";

const MODIFIERS = ["Control", "Meta", "Alt", "Shift"] as const;

export function isMac(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
}

/** Ctrl, or Cmd on a Mac: the key app shortcuts start with by default. */
function mod(mac: boolean): KeyName {
  return mac ? "Meta" : "Control";
}

/** In the order the cheat sheet and the editor list them. */
export function defaultKeybindings(mac = isMac()): Keybindings {
  const m = mod(mac);
  return {
    search_everywhere: [m, "KeyK"],
    palette: [m, "KeyP"],
    settings: [m, "Comma"],
    cheatsheet: [m, "Slash"],
    search: [m, "KeyF"],
    emoji: [m, "KeyE"],
    composer: ["Slash"],
    mute: [m, "Shift", "KeyM"],
    deafen: [m, "Shift", "KeyD"],
    voice: [m, "Shift", "KeyV"],
    channel_prev: ["Alt", "ArrowUp"],
    channel_next: ["Alt", "ArrowDown"],
    hub_prev: [m, "ArrowUp"],
    hub_next: [m, "ArrowDown"],
  };
}

export const KEYBIND_ACTIONS = Object.keys(defaultKeybindings(false)) as KeybindAction[];

/** Each action's name in the catalogs. */
export const KEYBIND_LABEL: Record<KeybindAction, string> = {
  search_everywhere: "shortcuts.action.search_everywhere",
  palette: "shortcuts.action.palette",
  settings: "shortcuts.action.settings",
  cheatsheet: "shortcuts.action.cheatsheet",
  search: "shortcuts.action.search",
  emoji: "shortcuts.action.emoji",
  composer: "shortcuts.action.composer",
  mute: "shortcuts.action.mute",
  deafen: "shortcuts.action.deafen",
  voice: "shortcuts.action.voice",
  channel_prev: "shortcuts.action.channel_prev",
  channel_next: "shortcuts.action.channel_next",
  hub_prev: "shortcuts.action.hub_prev",
  hub_next: "shortcuts.action.hub_next",
};

/** One name per physical key, the two sides of a modifier folded together. */
export function keyName(code: string): KeyName {
  if (code === "ControlLeft" || code === "ControlRight") return "Control";
  if (code === "MetaLeft" || code === "MetaRight" || code === "OSLeft" || code === "OSRight") return "Meta";
  if (code === "AltLeft" || code === "AltRight") return "Alt";
  if (code === "ShiftLeft" || code === "ShiftRight") return "Shift";
  return code;
}

export function isModifier(name: KeyName): boolean {
  return (MODIFIERS as readonly string[]).includes(name);
}

/** Modifiers first in a fixed order, then the other keys by name, no repeats:
 *  two bindings with the same keys compare equal. */
export function canonical(keys: Iterable<KeyName>): Binding {
  const set = new Set([...keys].map(keyName));
  const mods = MODIFIERS.filter((m) => set.has(m));
  const rest = [...set].filter((k) => !isModifier(k)).sort();
  return [...mods, ...rest];
}

export function sameBinding(a: Binding | null | undefined, b: Binding | null | undefined): boolean {
  if (!a || !b) return false;
  const x = canonical(a);
  const y = canonical(b);
  return x.length === y.length && x.every((k, i) => k === y[i]);
}

export function resolveKeybindings(overrides: KeybindOverrides, mac = isMac()): Keybindings {
  const out = defaultKeybindings(mac);
  for (const action of KEYBIND_ACTIONS) {
    if (action in overrides) {
      const b = overrides[action];
      out[action] = b && b.length > 0 ? canonical(b) : null;
    }
  }
  return out;
}

// Keys that put a character in a text field when pressed without Ctrl, Alt or
// Cmd. Shift does not count: Shift+A types "A".
const TYPING_KEYS = new Set([
  "Space", "Minus", "Equal", "BracketLeft", "BracketRight", "Backslash", "Semicolon",
  "Quote", "Backquote", "Comma", "Period", "Slash", "IntlBackslash", "IntlRo", "IntlYen",
  "Enter", "Tab", "Backspace", "Delete",
]);

function typesSomething(name: KeyName): boolean {
  return /^(Key|Digit|Numpad)/.test(name) || TYPING_KEYS.has(name);
}

/** A binding that types something does not fire while focus is in a text
 *  field; F-keys, media keys and anything with Ctrl, Alt or Cmd fire everywhere. */
export function bindingTypes(binding: Binding): boolean {
  if (binding.some((k) => k === "Control" || k === "Alt" || k === "Meta")) return false;
  return binding.some(typesSomething);
}

// Ctrl (or Cmd) with one of these, Shift or not, edits text: select all,
// copy, paste, paste as plain text, cut, undo, redo.
const EDITING = new Set(["KeyA", "KeyC", "KeyV", "KeyX", "KeyZ", "KeyY"]);

/** A binding a text field already answers, so it does not fire there. */
export function editsText(binding: Binding): boolean {
  const b = canonical(binding);
  if (!(b.includes("Control") || b.includes("Meta")) || b.includes("Alt")) return false;
  const rest = b.filter((k) => !isModifier(k));
  return rest.length === 1 && EDITING.has(rest[0]);
}

/** The ones the browser keeps for itself: a page never receives them. */
export function isReserved(binding: Binding): boolean {
  const b = canonical(binding);
  const hasMod = b.includes("Control") || b.includes("Meta");
  if (!hasMod) return false;
  const rest = b.filter((k) => !isModifier(k));
  if (rest.length !== 1) return false;
  const others = b.filter((k) => isModifier(k) && k !== "Control" && k !== "Meta");
  if (others.some((k) => k !== "Shift")) return false;
  return rest[0] === "KeyW" || rest[0] === "KeyT" || rest[0] === "KeyN";
}

/** The action already holding this binding, other than `except`. */
export function conflictOf(
  bindings: Keybindings,
  binding: Binding,
  except: KeybindAction,
): KeybindAction | null {
  for (const action of KEYBIND_ACTIONS) {
    if (action !== except && sameBinding(bindings[action], binding)) return action;
  }
  return null;
}

/** Whether the keys held now are exactly this binding. */
export function heldMatches(held: ReadonlySet<KeyName>, binding: Binding | null): boolean {
  if (!binding || binding.length === 0 || held.size !== binding.length) return false;
  return binding.every((k) => held.has(k));
}

const ARROWS: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };
const PUNCT: Record<string, string> = {
  Slash: "/", Comma: ",", Period: ".", Semicolon: ";", Quote: "'", Backquote: "`",
  Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\",
  Space: "Space", Escape: "Esc",
};

/** What a key is called on screen. */
export function keyLabel(name: KeyName, mac = isMac()): string {
  if (name === "Control") return "Ctrl";
  if (name === "Meta") return mac ? "Cmd" : "Win";
  if (name === "Alt") return mac ? "Option" : "Alt";
  if (name === "Shift") return "Shift";
  if (ARROWS[name]) return ARROWS[name];
  if (PUNCT[name]) return PUNCT[name];
  if (name.startsWith("Key")) return name.slice(3);
  if (name.startsWith("Digit")) return name.slice(5);
  if (name.startsWith("Numpad")) return `Num ${name.slice(6)}`;
  return name;
}

export function formatBinding(binding: Binding | null, mac = isMac()): string {
  if (!binding || binding.length === 0) return "";
  return canonical(binding).map((k) => keyLabel(k, mac)).join("+");
}

export function parseOverrides(raw: string | null): KeybindOverrides {
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const out: KeybindOverrides = {};
    for (const action of KEYBIND_ACTIONS) {
      const v = obj[action];
      if (v === null) out[action] = null;
      else if (Array.isArray(v) && v.length > 0 && v.length <= MAX_KEYS && v.every((k) => typeof k === "string")) {
        out[action] = canonical(v as string[]);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeOverrides(overrides: KeybindOverrides): string {
  return JSON.stringify(overrides);
}
