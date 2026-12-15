import { describe, expect, it } from "vitest";
import { checkDmPeer } from "../dmPeer";

describe("checkDmPeer", () => {
  it("names the one other member", () => {
    expect(checkDmPeer(["me", "bob"], "me", null)).toEqual({ peer: "bob" });
    expect(checkDmPeer(["bob", "me"], "me", "bob")).toEqual({ peer: "bob" });
  });

  it("refuses a list with nobody else, which used to send in the clear", () => {
    expect(checkDmPeer(["me"], "me", null)).toEqual({ refused: "no_peer" });
    expect(checkDmPeer([], "me", "bob")).toEqual({ refused: "no_peer" });
  });

  it("refuses a 1:1 the hub lists with two others", () => {
    expect(checkDmPeer(["me", "bob", "ghost"], "me", null)).toEqual({ refused: "no_peer" });
  });

  it("refuses a peer other than the one pinned", () => {
    expect(checkDmPeer(["me", "ghost"], "me", "bob")).toEqual({ refused: "peer_changed" });
  });
});
