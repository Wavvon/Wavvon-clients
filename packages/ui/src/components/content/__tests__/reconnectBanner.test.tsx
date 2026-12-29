// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { ReconnectBanner } from "../ReconnectBanner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function mount(onReconnect: () => void | Promise<void>) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  await act(async () => { createRoot(host).render(<ReconnectBanner reconnecting onReconnect={onReconnect} />); });
  return host.querySelector("button")!;
}

describe("ReconnectBanner (#931)", () => {
  it("can be pressed while the automatic attempts run", async () => {
    let calls = 0;
    const button = await mount(() => { calls++; });
    expect(button.disabled).toBe(false);
    await act(async () => { button.click(); });
    expect(calls).toBe(1);
    expect(button.disabled).toBe(false);
  });

  it("waits for a manual attempt in flight", async () => {
    let done = () => {};
    const button = await mount(() => new Promise<void>((resolve) => { done = resolve; }));
    await act(async () => { button.click(); });
    expect(button.disabled).toBe(true);
    await act(async () => { done(); });
    expect(button.disabled).toBe(false);
  });
});
