import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AudioAdvancedPage } from "../settings/voice/AudioAdvancedPage";
import { MicActivationCards } from "../settings/voice/MicActivationCards";
import { keyLabel } from "../settings/voice/keyLabel";
import type { VoiceSettingsValues } from "../settings/voice/voiceSettingsTypes";

const values: VoiceSettingsValues = {
  inputDevice: "",
  outputDevice: "",
  mode: "vad",
  vadThreshold: 0.02,
  pttKey: "ControlLeft",
  profile: "standard",
  customApp: "voip",
  customBitrate: null,
  customNoiseSuppress: true,
  customVad: true,
  customFrameMs: 20,
  customComplexity: 9,
  mediaOutputDevice: "",
  cameraDevice: "",
  bgMode: "none",
  bgSource: null,
};

describe("keyLabel", () => {
  it("names modifiers and letters the way a keycap does", () => {
    expect(keyLabel("ControlLeft")).toBe("Ctrl");
    expect(keyLabel("KeyT")).toBe("T");
    expect(keyLabel("Digit5")).toBe("5");
    expect(keyLabel("Space")).toBe("Space");
  });
});

describe("Audio avanzato", () => {
  it("holds the custom card inert until the Personalizzata profile is picked", () => {
    const off = renderToStaticMarkup(<AudioAdvancedPage values={values} patch={() => {}} />);
    expect(off).toContain('<fieldset class="vs-fieldset" disabled=""');
    const on = renderToStaticMarkup(<AudioAdvancedPage values={{ ...values, profile: "custom" }} patch={() => {}} />);
    expect(on).not.toContain("disabled=\"\" class=\"vs-fieldset\"");
    expect(on).not.toContain('<fieldset class="vs-fieldset" disabled=""');
  });

  it("disables the screen-share output where the app cannot route it", () => {
    const web = renderToStaticMarkup(<AudioAdvancedPage values={values} patch={() => {}} />);
    expect(web).toMatch(/<select id="adv-media-out"[^>]*disabled/);
    const desktop = renderToStaticMarkup(<AudioAdvancedPage values={values} patch={() => {}} mediaOutputs={[]} />);
    expect(desktop).not.toMatch(/<select id="adv-media-out"[^>]*disabled/);
  });

  it("shows Auto on while the bitrate is automatic", () => {
    const html = renderToStaticMarkup(<AudioAdvancedPage values={values} patch={() => {}} />);
    expect(html).toMatch(/id="adv-bitrate-auto"[^>]*checked/);
  });
});

describe("Quando si accende il microfono", () => {
  it("marks the picked card", () => {
    const html = renderToStaticMarkup(
      <MicActivationCards mode="ptt" onMode={() => {}} threshold={0.02} onThreshold={() => {}} level={0} pttKey="KeyT" onPttKey={() => {}} />,
    );
    expect(html.match(/vs-mode-card selected/g)).toHaveLength(1);
    expect(html).toContain(">T<");
  });
});
