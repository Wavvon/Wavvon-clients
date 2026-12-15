import { useEffect, useRef } from "react";
import {
  KEYBIND_ACTIONS,
  bindingTypes,
  editsText,
  heldMatches,
  isModifier,
  keyName,
  type KeyName,
  type KeybindAction,
  type Keybindings,
} from "./keybinds";

export interface ShortcutContext {
  /** Focus is in a text field. */
  inText: boolean;
}

/** What an action does in this app. Returning false means "not here": the
 *  key then goes on to the page as if no shortcut matched. */
export type ShortcutHandlers = Partial<Record<KeybindAction, (ctx: ShortcutContext) => boolean | void>>;

function isTextField(el: Element | null): boolean {
  if (!el) return false;
  const tag = (el as HTMLElement).tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el as HTMLElement).isContentEditable;
}

/** The keys held now. Modifiers are read from the event's own flags at every
 *  key, so a modifier released while the window was not looking is dropped. */
export class HeldKeys {
  readonly keys = new Set<KeyName>();

  down(e: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): void {
    this.syncModifiers(e);
    const name = keyName(e.code);
    if (!isModifier(name)) this.keys.add(name);
  }

  up(e: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): void {
    const name = keyName(e.code);
    this.keys.delete(name);
    // On a Mac no keyup arrives for a key released while Cmd is down, so
    // letting go of Cmd lets go of everything pressed with it.
    if (name === "Meta") for (const k of [...this.keys]) if (!isModifier(k)) this.keys.delete(k);
    this.syncModifiers(e);
  }

  clear(): void {
    this.keys.clear();
  }

  private syncModifiers(e: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): void {
    const flags: [KeyName, boolean][] = [
      ["Control", e.ctrlKey], ["Meta", e.metaKey], ["Alt", e.altKey], ["Shift", e.shiftKey],
    ];
    for (const [k, on] of flags) {
      if (on) this.keys.add(k);
      else this.keys.delete(k);
    }
  }
}

/** The action whose binding is exactly the keys held, if the key just pressed
 *  is part of it and focus allows it. */
export function matchAction(
  bindings: Keybindings,
  held: ReadonlySet<KeyName>,
  pressed: KeyName,
  inText: boolean,
): KeybindAction | null {
  for (const action of KEYBIND_ACTIONS) {
    const b = bindings[action];
    if (!b || !b.includes(pressed) || !heldMatches(held, b)) continue;
    if (inText && (bindingTypes(b) || editsText(b))) continue;
    return action;
  }
  return null;
}

/** The app-wide shortcut listener both apps mount, each with its own handlers. */
export function useShortcuts(bindings: Keybindings, handlers: ShortcutHandlers, enabled = true): void {
  const latest = useRef({ bindings, handlers });
  latest.current = { bindings, handlers };

  useEffect(() => {
    if (!enabled) return;
    const held = new HeldKeys();
    function onDown(e: KeyboardEvent) {
      held.down(e);
      if (e.repeat) return;
      const inText = isTextField(document.activeElement);
      const action = matchAction(latest.current.bindings, held.keys, keyName(e.code), inText);
      if (!action) return;
      const handler = latest.current.handlers[action];
      if (!handler) return;
      if (handler({ inText }) === false) return;
      e.preventDefault();
    }
    function onUp(e: KeyboardEvent) {
      held.up(e);
    }
    function onBlur() {
      held.clear();
    }
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [enabled]);
}
