import { rawFetch, hubFetch } from "../http";
import { loadSavedHubs } from "../storage";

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

// A member's own earned certifications, read from every hub they're on
// (the endpoint is a public read). Deduped by signature. Mirrors the
// desktop `fetch_my_certs` fan-out.
export async function listMyCertifications(myPubkey: string): Promise<Certification[]> {
  const hubs = loadSavedHubs();
  const seen = new Set<string>();
  const out: Certification[] = [];
  for (const hub of hubs) {
    try {
      const res = await rawFetch(`${hub.hub_url}/identity/${myPubkey}/certs`);
      const certs = (await res.json()) as Certification[];
      for (const c of certs) {
        if (!seen.has(c.signature)) {
          seen.add(c.signature);
          out.push({ ...c, hub_url: hub.hub_url });
        }
      }
    } catch {
      // Skip unreachable hubs — surface the rest.
    }
  }
  return out;
}

/** The certificates to present at `authUrl`'s `/auth/verify`: those `subject`
 *  holds from an issuer the hub trusts, read from every saved hub's public
 *  portfolio. Empty when the hub trusts no issuer (no `cert_requirement` in
 *  its `/info`). Badges are left out: a badge never opens a door. Presenting
 *  is a hint; the hub asks the issuer itself before it admits anyone.
 *  Mirrors the desktop `presentable_certs`. */
export async function presentableCertifications(authUrl: string, subject: string): Promise<Certification[]> {
  let trusted: string[] = [];
  try {
    const info = (await (await rawFetch(`${authUrl}/info`)).json()) as {
      cert_requirement?: { trusted_issuers?: string[]; trusted_types?: { issuer: string }[] } | null;
    };
    const req = info.cert_requirement;
    trusted = [...(req?.trusted_issuers ?? []), ...(req?.trusted_types ?? []).map((t) => t.issuer)];
  } catch {
    return [];
  }
  if (trusted.length === 0) return [];
  return (await listMyCertifications(subject))
    .filter((c) => !c.payload.label && c.payload.standing === "good" && trusted.includes(c.payload.issuer_pubkey))
    .map(({ payload, signature }) => ({ payload, signature }));
}
