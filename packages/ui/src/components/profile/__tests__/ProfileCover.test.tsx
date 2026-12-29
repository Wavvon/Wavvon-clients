// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { ProfileCoverControls } from "../ProfileCover";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await initI18n();
  await i18n.changeLanguage("en");
});

describe("the profile cover pencil", () => {
  it("offers any colour, an image and the default cover, with no fixed swatches", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const accents: (string | null)[] = [];
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ProfileCoverControls accent="#123456" hasImage={false} onAccent={(c) => accents.push(c)} onImage={() => undefined} />
        </I18nextProvider>,
      );
    });
    expect(host.querySelector("[role=dialog]")).toBeNull();
    await act(async () => (host.querySelector("button[aria-label='Change cover']") as HTMLButtonElement).click());
    const color = host.querySelector("input[type=color]") as HTMLInputElement;
    expect(color.value).toBe("#123456");
    expect(host.querySelector("input[type=file]")).not.toBeNull();
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(color, "#abcdef");
      color.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const clear = [...host.querySelectorAll("button")].find((b) => b.textContent === "Default cover") as HTMLButtonElement;
    await act(async () => clear.click());
    expect(accents).toEqual(["#abcdef", null]);
    root.unmount();
    host.remove();
  });
});
