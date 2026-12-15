import { useEffect, useRef, useState } from "react";

export function bareKey(pubkey: string): string {
  return pubkey.replace(/^ed25519:/, "").toLowerCase();
}

/** Resolves listing authors to the name on their directory identity; keys without one stay absent. */
export function useAuthorNames(
  pubkeys: string[],
  base: string,
  fetchWithTimeout: (url: string) => Promise<Response>,
): Record<string, string> {
  const [authors, setAuthors] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const joined = pubkeys.join("|");
  useEffect(() => {
    for (const key of new Set(joined ? joined.split("|").map(bareKey) : [])) {
      if (asked.current.has(key)) continue;
      asked.current.add(key);
      fetchWithTimeout(`${base}/api/identities/${key}`)
        .then((res) => (res.ok ? (res.json() as Promise<{ name?: string }>) : null))
        .then((doc) => {
          if (doc && typeof doc.name === "string" && doc.name) setAuthors((a) => ({ ...a, [key]: doc.name as string }));
        })
        .catch(() => {});
    }
  }, [joined, base, fetchWithTimeout]);
  return authors;
}
