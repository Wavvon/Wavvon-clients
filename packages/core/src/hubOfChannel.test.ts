import { expect, it } from "vitest";
import { hubOfChannel } from "./hubOfChannel";

it("finds the joined hub that shows a channel, past one that is down or refuses", async () => {
  const answers: Record<string, () => Promise<{ permissions: string[] }>> = {
    down: async () => { throw new Error("unreachable"); },
    closed: async () => ({ permissions: [] }),
    ally: async () => ({ permissions: ["messages.read"] }),
  };
  expect(await hubOfChannel(["down", "closed", "ally"], "c", (h) => answers[h]())).toBe("ally");
  expect(await hubOfChannel(["down", "closed"], "c", (h) => answers[h]())).toBeUndefined();
});
