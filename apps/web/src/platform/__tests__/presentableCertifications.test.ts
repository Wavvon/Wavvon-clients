import { describe, it, expect, afterEach, vi } from "vitest";

vi.mock("../storage", () => ({
  loadSavedHubs: () => [{ hub_url: "https://home.example" }],
}));

import { presentableCertifications } from "../commands/certifications";

const TRUSTED = "11".repeat(32);
const cert = (sig: string, payload: Record<string, unknown>) => ({
  signature: sig,
  payload: { issuer_pubkey: TRUSTED, standing: "good", ...payload },
});

function stubFetch(info: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "https://hub.example/info") return new Response(JSON.stringify(info));
      if (url === "https://home.example/identity/me/certs") {
        return new Response(
          JSON.stringify([
            cert("ok", {}),
            cert("badge", { label: "Veteran" }),
            cert("revoked", { standing: "revoked" }),
            cert("stranger", { issuer_pubkey: "22".repeat(32) }),
          ]),
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    }),
  );
}

describe("presentableCertifications", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps only good, unlabelled certs from an issuer the hub trusts", async () => {
    stubFetch({ cert_requirement: { trusted_issuers: [TRUSTED] } });
    const certs = await presentableCertifications("https://hub.example", "me");
    expect(certs.map((c) => c.signature)).toEqual(["ok"]);
  });

  it("presents nothing to a hub that trusts no issuer", async () => {
    stubFetch({});
    expect(await presentableCertifications("https://hub.example", "me")).toEqual([]);
  });
});
