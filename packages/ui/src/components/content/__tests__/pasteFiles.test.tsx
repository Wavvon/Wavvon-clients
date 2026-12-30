// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { ChannelComposer } from "../ChannelComposer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const shot = () => new File(["x"], "image.png", { type: "image/png" });
let root: Root;

async function show(props: Partial<Parameters<typeof ChannelComposer>[0]> = {}) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const add = vi.fn();
  root = createRoot(host);
  await act(async () => root.render(
    <I18nextProvider i18n={i18n}>
      <ChannelComposer
        channelName="c" activeHubUrl={undefined} inputText="" replyTarget={null} attach={{ add, count: 0 }}
        users={[]} messageInputRef={createRef<HTMLInputElement>()}
        onInputTextChange={() => {}} onKeyDown={() => {}} onSend={() => {}} onPingTyping={() => {}} onSetReplyTarget={() => {}}
        {...props}
      />
    </I18nextProvider>,
  ));
  return { host, add };
}

/** Pastes at `target`; true when the paste was taken over. */
async function paste(target: Element, files: File[], text = "") {
  const e = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(e, "clipboardData", { value: { files, getData: () => text } });
  await act(async () => { target.dispatchEvent(e); });
  return e.defaultPrevented;
}

describe("Ctrl+V with a picture (Wavvon-clients#1235)", () => {
  beforeAll(async () => { await initI18n("en"); });
  afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; });

  it("adds it from the message field and with nothing focused, under a readable name", async () => {
    const { host, add } = await show();
    expect(await paste(host.querySelector("input[type=text]")!, [shot()])).toBe(true);
    expect(await paste(document.body, [shot()])).toBe(true);
    expect(add).toHaveBeenCalledTimes(2);
    expect(add.mock.calls[0][0][0].name).toMatch(/^Pasted image \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png$/);
  });

  it("keeps the names of copied files, also when the file manager adds them as text", async () => {
    const { add } = await show();
    const old = new File(["x"], "image.png", { type: "image/png", lastModified: 1 });
    await paste(document.body, [old, new File(["y"], "notes.txt")], "image.png\rnotes.txt");
    expect(add.mock.calls[0][0].map((f: File) => f.name)).toEqual(["image.png", "notes.txt"]);
  });

  it("leaves text alone, also when a picture of it comes along", async () => {
    const { add } = await show();
    expect(await paste(document.body, [], "hello")).toBe(false);
    expect(await paste(document.body, [shot()], "A1\tB1")).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });

  it("stays out of other fields and open windows", async () => {
    const { add } = await show();
    const field = document.body.appendChild(document.createElement("textarea"));
    expect(await paste(field, [shot()])).toBe(false);
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    expect(await paste(document.body, [shot()])).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });

  it("says why when files are not allowed", async () => {
    const { host, add } = await show({ disabledReason: "Not here" });
    expect(host.querySelector("[role=alert]")).toBeNull();
    await paste(document.body, [shot()]);
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Not here");
    expect(add).not.toHaveBeenCalled();
  });
});
