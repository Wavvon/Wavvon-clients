import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { VoiceStage, orderedPins, type VoiceFloor, type VoiceStagePins } from "../content/VoiceStage";

const noop = () => {};
const floor = (over: Partial<VoiceFloor>): VoiceFloor => ({
  hands: [], maySpeak: true, canGrant: false,
  onRaise: noop, onLower: noop, onGrant: noop, onDismiss: noop,
  ...over,
});

function render(f: VoiceFloor | undefined, me = "me") {
  return renderToStaticMarkup(
    <VoiceStage
      participants={[{ public_key: "me", display_name: "Me" }, { public_key: "ann", display_name: "Ann" }]}
      speaking={new Set()}
      avatars={new Map()}
      inThisRoom
      onJoin={noop}
      publicKey={me}
      floor={f}
    />,
  );
}

describe("VoiceStage floor", () => {
  it("offers a raised hand to someone the room does not carry", () => {
    expect(render(floor({ maySpeak: false }))).toContain("voice.stage.raise_hand");
  });
  it("offers to lower it once it is up", () => {
    const html = render(floor({ maySpeak: false, hands: ["me"] }));
    expect(html).toContain("voice.stage.lower_hand");
    expect(html).not.toContain("voice.stage.raise_hand");
  });
  it("shows a moderator who is asking, with the answer", () => {
    const html = render(floor({ canGrant: true, hands: ["ann"] }));
    expect(html).toContain("voice.stage.grant");
    expect(html).toContain("voice.stage.dismiss");
  });
  it("says nothing on a hub without the floor", () => {
    expect(render(undefined)).not.toContain("voice.stage.raise_hand");
  });
});

describe("VoiceStage cameras", () => {
  const people = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ public_key: i === 0 ? "cam" : `p${i}`, display_name: `P${i}` }));
  function stage(over: object) {
    return renderToStaticMarkup(
      <VoiceStage
        participants={people(3)}
        speaking={new Set()}
        avatars={new Map()}
        inThisRoom
        onJoin={noop}
        publicKey="me"
        camerasOn={new Set(["cam"])}
        onWatchCamera={noop}
        {...over}
      />,
    );
  }
  it("tells that a camera is on, and opens it only when asked", () => {
    const html = stage({});
    expect(html).toContain("cam-badge");
    expect(html).toContain("voice.stage.open_camera_of");
    expect(html).not.toContain("voice-tile-camera");
  });
  it.each([3, 13])("shows an opened camera in its owner's tile, and a way to close it (%i people)", (n) => {
    const html = stage({ participants: people(n), cameras: new Map([["cam", {} as MediaStream]]) });
    expect(html).toContain("voice-tile-camera");
    expect(html).toContain("voice.stage.close_camera_of");
    expect(html).not.toContain("cam-badge");
  });
  it("says why a camera cannot be opened", () => {
    expect(stage({ cameraUnavailable: "too old" })).toMatch(/voice-tile-open-camera" disabled="" title="too old"/);
  });
  it("shows whose camera is on before the room is entered", () => {
    const html = stage({ inThisRoom: false, onWatchCamera: undefined, cameraUnavailable: "join first" });
    expect(html).toContain("cam-badge");
    expect(html).toMatch(/voice-tile-open-camera" disabled="" title="join first"/);
  });
});

describe("VoiceStage hub pins", () => {
  const stage = (over: Partial<VoiceStagePins>): VoiceStagePins => ({ pins: [], canPin: false, onPin: noop, onUnpin: noop, ...over });
  function withPins(p: VoiceStagePins) {
    return renderToStaticMarkup(
      <VoiceStage
        participants={[{ public_key: "me", display_name: "Me" }, { public_key: "ann", display_name: "Ann" }]}
        speaking={new Set()}
        avatars={new Map()}
        inThisRoom
        onJoin={noop}
        publicKey="me"
        stagePins={p}
      />,
    );
  }
  it("puts the hub's pins on the stage for everyone", () => {
    expect(withPins(stage({ pins: ["ann"] }))).toContain("voice.stage.stage_label");
  });
  it("offers pinning only to a moderator", () => {
    expect(withPins(stage({}))).not.toContain("voice-tile-pin");
    expect(withPins(stage({ canPin: true }))).toContain("voice-tile-pin");
  });
  it("lets a member step off the stage themselves, and nobody else", () => {
    const html = withPins(stage({ pins: ["me", "ann"] }));
    expect(html.split("voice.stage.unpin").length - 1).toBe(2);
  });
  it("keeps the viewer's order and appends new pins", () => {
    expect(orderedPins(["a", "b", "c"], ["c", "x", "a"])).toEqual(["c", "a", "b"]);
  });
});
