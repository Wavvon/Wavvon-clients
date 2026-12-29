// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import type { User } from "../../types";
import { useMessageEmojis, type EmojisOf } from "../useMessageEmojis";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const emoji = (id: string, name: string, hub_public_key = "") => ({ id, name, url: `/emojis/${id}/image`, hub_public_key });

it("reads a name as the author's hub does, then as ours, then as any ally", async () => {
  const members = [{ public_key: "ada", hub_public_key: "rocca" }, { public_key: "bea", hub_public_key: "casa" }] as unknown as User[];
  let of!: EmojisOf;
  const Probe = () => {
    of = useMessageEmojis({
      activeHubId: "casa",
      channelId: "c",
      allianceId: "pact",
      members,
      loadHubEmojis: async () => [emoji("own", "raid")],
      loadAllianceEmojis: async () => [emoji("theirs", "raid", "rocca"), emoji("only", "tower", "rocca")],
    });
    return null;
  };
  const root = createRoot(document.createElement("div"));
  await act(async () => { root.render(<Probe />); });
  expect(of("ada").get("raid")?.id).toBe("theirs");
  expect(of("bea").get("raid")?.id).toBe("own");
  expect(of("bea").get("tower")?.id).toBe("only");
  expect(of("stranger").get("raid")?.id).toBe("own");
  act(() => root.unmount());
});
