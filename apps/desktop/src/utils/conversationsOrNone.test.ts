import { describe, expect, it, vi } from "vitest";
import { conversationsOrNone } from "./conversationsOrNone";

describe("the DM list on a hub load", () => {
  it("is empty and silent without a home hub, so the rest of the load goes on", async () => {
    const report = vi.fn();
    expect(await conversationsOrNone(() => Promise.reject("no_home_hub"), report)).toEqual([]);
    expect(report).not.toHaveBeenCalled();
  });

  it("reports any other failure, still without stopping the load", async () => {
    const report = vi.fn();
    expect(await conversationsOrNone(() => Promise.reject(new Error("hub down")), report)).toEqual([]);
    expect(report).toHaveBeenCalledWith("Error: hub down");
  });

  it("passes the list through when it loads", async () => {
    expect(await conversationsOrNone(async () => [{ id: "c1" }], vi.fn())).toEqual([{ id: "c1" }]);
  });
});
