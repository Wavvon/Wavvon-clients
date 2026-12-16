import { describe, expect, it, vi } from "vitest";
import { dhScalarFromSeed, verifyRevocation, type PairingStatus } from "@wavvon/sdk";
import { bytesToHex } from "@wavvon/core";
import { setSession, setActiveHubId, resetHubSessions } from "../session";
import { stubFetch, clientFor } from "./fetchStub";
import {
  approvePairingClaim,
  claimPairingOffer,
  createPairingHost,
  parsePairingCode,
  revokeDevice,
  waitForPairingClaim,
  waitForPairingComplete,
} from "../commands/identity";
import { masterPublicKeyHex } from "../../identity/master";

const HUB = "https://hub.example";
const OLD_DEVICE = "11".repeat(32);

// The hub is a pairing mailbox: it keeps what each side posts and reports the
// state, which is all the flow asks of it.
function mailbox() {
  const posts: Record<string, unknown> = {};
  let status: PairingStatus = { state: "pending" };
  stubFetch(vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    if (path.startsWith("/identity/pairing/status/")) return Response.json(status);
    posts[path] = JSON.parse(init!.body as string);
    if (path === "/identity/pairing/claim") {
      const claim = posts[path] as { subkey_pubkey: string; device_label: string };
      status = { state: "claimed", subkey_pubkey: claim.subkey_pubkey, device_label: claim.device_label };
    }
    if (path === "/identity/pairing/complete") {
      const done = posts[path] as { cert: never; wrapped_blob_key_hex: string; wrapped_dh_seed_hex: string };
      status = { state: "complete", ...done };
    }
    return new Response("{}", { status: 200 });
  }));
  return posts;
}

describe("pairing a new device", () => {
  it("hands the new device a cert for the master and the canonical DH scalar", async () => {
    mailbox();
    const host = await createPairingHost(HUB, OLD_DEVICE);
    expect(JSON.parse(host.code).master_pubkey).toBe(masterPublicKeyHex(OLD_DEVICE));

    const claimed = await claimPairingOffer(parsePairingCode(host.code), "  Laptop ");
    const claim = await waitForPairingClaim(host);
    expect(claim).toMatchObject({ subkeyPubkey: claimed.subkeyPubkey, deviceLabel: "Laptop", fingerprint: claimed.fingerprint });

    await approvePairingClaim(host, OLD_DEVICE, claim);
    const paired = await waitForPairingComplete(claimed);

    expect(paired.cert.master_pubkey).toBe(masterPublicKeyHex(OLD_DEVICE));
    expect(paired.cert.subkey_pubkey).toBe(claimed.subkeyPubkey);
    expect(paired.cert.fallback_hubs).toEqual([HUB]);
    expect(paired.dhScalar).toBe(bytesToHex(dhScalarFromSeed(OLD_DEVICE)));
  });

  it("refuses a code that is not a signed offer", () => {
    expect(() => parsePairingCode("{}")).toThrow();
    expect(() => parsePairingCode("nonsense")).toThrow();
  });
});

describe("revoking a device", () => {
  it("posts a master-signed revocation to the active hub", async () => {
    resetHubSessions();
    setSession("h", { hub_id: "h", hub_url: HUB, hub_pubkey: "h", hub_name: "Hub", hub_icon: null, token: "t", ws: null });
    setActiveHubId("h");
    await clientFor(HUB, "t");
    const posted: { url: string; body: Record<string, unknown> }[] = [];
    stubFetch(vi.fn(async (url: string, init?: RequestInit) => {
      posted.push({ url, body: JSON.parse(init!.body as string) });
      return new Response("{}", { status: 200 });
    }));

    await revokeDevice(OLD_DEVICE, "ab".repeat(32));

    expect(posted).toHaveLength(1);
    expect(posted[0].url).toBe(`${HUB}/identity/${masterPublicKeyHex(OLD_DEVICE)}/revocations`);
    expect(verifyRevocation(posted[0].body as never)).toBe(true);
  });
});
