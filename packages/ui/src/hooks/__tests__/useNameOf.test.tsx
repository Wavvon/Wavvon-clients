// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { useNameOf } from "../useNameOf";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("names an ally from the voice room, and still once they left it", () => {
  let nameOf!: (pk: string) => string;
  function Probe({ rooms }: { rooms: Record<string, { public_key: string; display_name: string }[]> }) {
    nameOf = useNameOf([{ public_key: "member", display_name: "Ada" }], rooms);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe rooms={{ room: [{ public_key: "ally-0123456", display_name: "Cam" }] }} />));
  expect(nameOf("member")).toBe("Ada");
  expect(nameOf("ally-0123456")).toBe("Cam");
  act(() => root.render(<Probe rooms={{ room: [] }} />));
  expect(nameOf("ally-0123456")).toBe("Cam");
  expect(nameOf("unknown-one")).toBe("unknown-");
  act(() => root.unmount());
});
