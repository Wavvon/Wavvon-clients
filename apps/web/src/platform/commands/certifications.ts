import { rawFetch, hubFetch } from "../http";
import { loadSavedHubs } from "../storage";
import { getScoped, setScoped } from "../../utils/accountScope";
import { loadIdentity } from "../../identity/store";
import { publicKeyHex } from "../../identity/master";

export interface Certification {
  payload: {
    subject_kind: string;
    issuer_pubkey: string;
    issuer_url: string;
    subject_pubkey: string;
    member_since: number;
    standing: "good" | "revoked";
    pow_level: number | null;
    issued_at: number;
    expires_at: number;
    capabilities: string[];
    // Achievement badge fields (present → this cert is a named badge).
    label?: string | null;
    description?: string | null;
    icon?: string | null;
  };
  signature: string;
  /** Which hub this cert was read from (client-side annotation). */
  hub_url?: string;
}

/** Admin: grant a named achievement badge to a member on the active hub. */
export async function grantUserBadge(
  subjectPubkey: string,
  label: string,
  description?: string,
  icon?: string,
): Promise<void> {
  await hubFetch(`/admin/certs/${subjectPubkey}/badge`, {
    method: "POST",
    body: JSON.stringify({ label, description: description || null, icon: icon || null }),
  });
}

// A member's own earned certifications, read from every saved hub (the
// endpoint is a public read, so a hub that removed them answers too, without
// what it revoked). Deduped by signature. When it reads the account's own
// subject it also updates the local copy sign-in presents from, so opening
// the list is how a member refreshes it. Mirrors the desktop `fetch_my_certs`.
export async function listMyCertifications(myPubkey: string): Promise<Certification[]> {
  const identity = await loadIdentity();
  const accountId = identity ? publicKeyHex(identity.seed_hex) : null;
  const ownSubject = identity && (identity.subkey_cert?.master_pubkey ?? accountId) === myPubkey;
  const lists = await Promise.all(
    loadSavedHubs().map(async (hub) => {
      if (ownSubject && accountId) {
        await refreshCertCopy(hub.hub_url, myPubkey, accountId);
        return (loadCertCopy(accountId)[hub.hub_url] ?? []).map((c) => ({ ...c, hub_url: hub.hub_url }));
      }
      try {
        const certs = (await (await rawFetch(`${hub.hub_url}/identity/${myPubkey}/certs`)).json()) as Certification[];
        return certs.map((c) => ({ ...c, hub_url: hub.hub_url }));
      } catch {
        // Skip unreachable hubs — surface the rest.
        return [];
      }
    }),
  );
  const seen = new Set<string>();
  return lists.flat().filter((c) => !seen.has(c.signature) && !!seen.add(c.signature));
}

// The certificates this account holds, kept on the device: one list per hub
// they were read from. Signing in presents from here and asks no one, so a
// saved hub that is down never holds up sign-in, and one account's key is
// never looked up at another account's hubs (Wavvon-clients#547). A stale
// copy is safe: the hub asks the issuer itself before it admits anyone.
const CERT_COPY_KEY = "wavvon:cert_copy";

type CertCopy = Record<string, Certification[]>;

function loadCertCopy(accountId: string): CertCopy {
  try {
    return (JSON.parse(getScoped(CERT_COPY_KEY, accountId) ?? "{}") as CertCopy) ?? {};
  } catch {
    return {};
  }
}

/** Re-read `subject`'s certificates from `hubUrl` into the account's copy.
 *  Called for a hub the account is already on. A failed read keeps the old
 *  list: "could not ask" is not "holds none". */
export async function refreshCertCopy(hubUrl: string, subject: string, accountId: string): Promise<void> {
  let certs: unknown;
  try {
    certs = await (await rawFetch(`${hubUrl}/identity/${subject}/certs`)).json();
  } catch {
    return;
  }
  if (!Array.isArray(certs)) return;
  const copy = loadCertCopy(accountId);
  copy[hubUrl] = certs as Certification[];
  setScoped(CERT_COPY_KEY, JSON.stringify(copy), accountId);
}

/** Drop a hub's list from the active account's copy, when the hub is
 *  removed or left: what it issued went with the membership. */
export function forgetCertCopy(hubUrl: string): void {
  try {
    const copy = JSON.parse(getScoped(CERT_COPY_KEY) ?? "{}") as CertCopy;
    delete copy[hubUrl];
    setScoped(CERT_COPY_KEY, JSON.stringify(copy));
  } catch {
    // A copy that does not parse is read as empty anyway.
  }
}

/** The certificates to present at `authUrl`'s `/auth/verify`: those in the
 *  account's local copy from an issuer the hub trusts. Empty when the hub
 *  trusts no issuer (no `cert_requirement` in its `/info`). Badges are left
 *  out: a badge never opens a door. Presenting is a hint; the hub asks the
 *  issuer itself before it admits anyone. Mirrors the desktop
 *  `presentable_certs`. */
export async function presentableCertifications(
  authUrl: string,
  subject: string,
  accountId: string,
): Promise<Certification[]> {
  type Info = { cert_requirement?: { trusted_issuers?: string[]; trusted_types?: { issuer: string }[] } | null };
  const info = await rawFetch(`${authUrl}/info`)
    .then((r) => r.json() as Promise<Info>)
    .catch(() => null);
  const req = info?.cert_requirement;
  const trusted = [...(req?.trusted_issuers ?? []), ...(req?.trusted_types ?? []).map((t) => t.issuer)];
  if (trusted.length === 0) return [];
  const seen = new Set<string>();
  return Object.values(loadCertCopy(accountId))
    .flat()
    .filter(
      (c) =>
        c.payload.subject_pubkey === subject &&
        !c.payload.label &&
        c.payload.standing === "good" &&
        trusted.includes(c.payload.issuer_pubkey),
    )
    .filter((c) => !seen.has(c.signature) && !!seen.add(c.signature))
    .map(({ payload, signature }) => ({ payload, signature }));
}
