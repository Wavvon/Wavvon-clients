import { describe, expect, it } from "vitest";
import { canonical } from "./keybinds";
import { PTT_OWNER, WHISPER_REPLY_OWNER, appOwner, takenBy, whisperListOwner, type TakenKey } from "./takenKeys";

const inUse: TakenKey[] = [
  { id: appOwner("composer"), keys: ["Slash"], label: "Focus composer" },
  { id: PTT_OWNER, keys: canonical(["KeyT"]), label: "Push to talk" },
  { id: whisperListOwner("a"), keys: canonical(["F8"]), label: "Whisper to Team" },
  { id: WHISPER_REPLY_OWNER, keys: canonical(["ControlRight"]), label: "Whisper reply" },
];

describe("keys in use", () => {
  it("refuse a voice key an app shortcut holds", () => {
    expect(takenBy(inUse, canonical(["Slash"]), PTT_OWNER)?.label).toBe("Focus composer");
  });

  it("refuse an app shortcut a voice key holds", () => {
    expect(takenBy(inUse, ["KeyT"], appOwner("palette"))?.label).toBe("Push to talk");
  });

  it("refuse one voice key for another, either side of a modifier", () => {
    expect(takenBy(inUse, canonical(["F8"]), WHISPER_REPLY_OWNER)?.label).toBe("Whisper to Team");
    expect(takenBy(inUse, canonical(["ControlLeft"]), PTT_OWNER)?.label).toBe("Whisper reply");
  });

  it("let an owner keep its own keys, and anyone take free ones", () => {
    expect(takenBy(inUse, canonical(["KeyT"]), PTT_OWNER)).toBeNull();
    expect(takenBy(inUse, ["F9"], PTT_OWNER)).toBeNull();
    expect(takenBy(inUse, ["Control", "KeyT"], appOwner("palette"))).toBeNull();
  });
});
