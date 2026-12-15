import { HeldKeys } from "./useShortcuts";
import { MAX_KEYS, canonical, type Binding } from "./keybinds";

export type RecordOutcome =
  | { kind: "binding"; binding: Binding }
  | { kind: "too_many" }
  | { kind: "cancel" };

type KeyEventLike = Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/** Records the keys actually held, any of them, and settles once every key
 *  is released: the binding is the most keys that were down at once. Escape
 *  pressed on its own cancels. */
export class KeyRecorder {
  private held = new HeldKeys();
  private most: Binding = [];

  down(e: KeyEventLike): RecordOutcome | null {
    if (e.code === "Escape" && this.held.keys.size === 0) return { kind: "cancel" };
    this.held.down(e);
    if (this.held.keys.size > this.most.length) this.most = canonical(this.held.keys);
    return null;
  }

  up(e: KeyEventLike): RecordOutcome | null {
    this.held.up(e);
    if (this.held.keys.size > 0 || this.most.length === 0) return null;
    if (this.most.length > MAX_KEYS) return { kind: "too_many" };
    return { kind: "binding", binding: this.most };
  }
}
