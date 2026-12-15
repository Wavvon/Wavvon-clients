import { useEffect, useState } from "react";

/** Copies text and reports which key was copied for two seconds. */
export function useCopy(): [string | null, (key: string, text: string) => void] {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  return [copied, (key, text) => { navigator.clipboard.writeText(text).catch(() => {}); setCopied(key); }];
}
