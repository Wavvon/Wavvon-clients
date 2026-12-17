import { describe, it, expect, afterEach, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("../../utils/accountScope", () => ({
  getScoped: (key: string, id: string) => store.get(`${id}:${key}`) ?? null,
  setScoped: (key: string, value: string, id: string) => store.set(`${id}:${key}`, value),
}));

vi.mock("../storage", () => ({ loadSavedHubs: () => [{ hub_url: "https://home.example" }] }));
vi.mock("../../identity/store", () => ({ loadIdentity: async () => ({ seed_hex: "seed", subkey_cert: { master_pubkey: "me" } }) }));
vi.mock("../../identity/master", () => ({ publicKeyHex: () => "acct" }));

import { listMyCertifications, presentableCertifications, refreshCertCopy } from "../commands/certifications";

const TRUSTED = "11".repeat(32);
const cert = (sig: string, payload: Record<string, unknown>) => ({
  signature: sig,
  payload: { issuer_pubkey: TRUSTED, subject_pubkey: "me", standing: "good", ...payload },
});

const urlOf = (input: unknown) => (input instanceof Request ? input.url : String(input));

let homeAnswers = true;
let kicked = false;

function stubFetch(info: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = urlOf(input);
      if (url === "https://hub.example/info") return new Response(JSON.stringify(info));
      if (url === "https://home.example/identity/me/certs") {
        if (!homeAnswers) throw new TypeError("Failed to fetch");
        if (kicked) return new Response("[]");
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
  afterEach(() => {
    vi.unstubAllGlobals();
    store.clear();
    homeAnswers = true;
    kicked = false;
  });

  it("drops what a hub revoked once the member refreshes their list", async () => {
    stubFetch({ cert_requirement: { trusted_issuers: [TRUSTED] } });
    await refreshCertCopy("https://home.example", "me", "acct");
    kicked = true;
    expect(await listMyCertifications("me")).toEqual([]);
    expect(await presentableCertifications("https://hub.example", "me", "acct")).toEqual([]);
  });

  it("presents from the local copy: good, unlabelled, from an issuer the hub trusts", async () => {
    stubFetch({ cert_requirement: { trusted_issuers: [TRUSTED] } });
    await refreshCertCopy("https://home.example", "me", "acct");
    const certs = await presentableCertifications("https://hub.example", "me", "acct");
    expect(certs.map((c) => c.signature)).toEqual(["ok"]);
  });

  it("asks no saved hub while signing in", async () => {
    stubFetch({ cert_requirement: { trusted_issuers: [TRUSTED] } });
    await refreshCertCopy("https://home.example", "me", "acct");
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();
    expect((await presentableCertifications("https://hub.example", "me", "acct")).length).toBe(1);
    expect(fetchMock.mock.calls.map((c) => urlOf(c[0]))).toEqual(["https://hub.example/info"]);
  });

  it("keeps the copy when a refresh cannot reach the hub", async () => {
    stubFetch({ cert_requirement: { trusted_issuers: [TRUSTED] } });
    await refreshCertCopy("https://home.example", "me", "acct");
    homeAnswers = false;
    await refreshCertCopy("https://home.example", "me", "acct");
    expect((await presentableCertifications("https://hub.example", "me", "acct")).length).toBe(1);
  });

  it("keeps one account's copy from another", async () => {
    stubFetch({ cert_requirement: { trusted_issuers: [TRUSTED] } });
    await refreshCertCopy("https://home.example", "me", "acct");
    expect(await presentableCertifications("https://hub.example", "me", "other")).toEqual([]);
  });

  it("presents nothing to a hub that trusts no issuer", async () => {
    stubFetch({});
    await refreshCertCopy("https://home.example", "me", "acct");
    expect(await presentableCertifications("https://hub.example", "me", "acct")).toEqual([]);
  });
});
