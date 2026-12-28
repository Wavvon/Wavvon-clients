// @vitest-environment happy-dom
import React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Hub } from "../../../types";
import { HubContextMenu } from "../HubContextMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("closes with Escape and with a click outside", () => {
  const onClose = vi.fn();
  const hub = { hub_id: "h", hub_name: "Den" } as Hub;
  const box = document.createElement("div");
  const root = createRoot(box);
  act(() => root.render(<HubContextMenu hub={hub} x={1} y={1} mode="all" onRemove={() => {}} onClose={onClose} />));
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  act(() => (box.querySelector(".context-menu-overlay") as HTMLElement).click());
  expect(onClose).toHaveBeenCalledTimes(2);
  act(() => root.unmount());
});
