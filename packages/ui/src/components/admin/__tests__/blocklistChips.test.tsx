// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { BlocklistChips, parseBlocklistInput } from "../BlocklistChips";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("parseBlocklistInput", () => {
  it("adds https, drops trailing slashes and splits on commas and spaces", () => {
    expect(parseBlocklistInput("a.example/, http://b.example  https://c.example").urls).toEqual([
      "https://a.example",
      "http://b.example",
      "https://c.example",
    ]);
  });

  it("rejects what the hub would", () => {
    expect(parseBlocklistInput("https://").invalid).toEqual(["https://"]);
    expect(parseBlocklistInput("valido!").invalid).toEqual(["valido!"]);
    expect(parseBlocklistInput(`${"a".repeat(520)}.example`).invalid).toHaveLength(1);
  });
});

function Harness({ start }: { start: string[] }) {
  const [v, setV] = useState(start);
  return <><BlocklistChips id="x" value={v} onChange={setV} /><output>{v.join("|")}</output></>;
}

async function mount(start: string[]) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(<Harness start={start} />); });
  return host;
}

function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("BlocklistChips", () => {
  it("turns Enter and a comma into chips, without duplicates", async () => {
    const host = await mount(["https://a.example"]);
    const input = host.querySelector("input")!;
    await act(async () => { type(input, "b.example"); });
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    await act(async () => { type(input, "a.example,"); });
    await act(async () => { type(input, "c.example,"); });
    expect(host.querySelector("output")!.textContent).toBe("https://a.example|https://b.example|https://c.example");
  });

  it("removes a chip with its x", async () => {
    const host = await mount(["https://a.example", "https://b.example"]);
    await act(async () => { host.querySelector<HTMLButtonElement>("button.hce-chip")!.click(); });
    expect(host.querySelector("output")!.textContent).toBe("https://b.example");
  });
});
