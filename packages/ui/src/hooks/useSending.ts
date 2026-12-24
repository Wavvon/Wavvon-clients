import { useRef, useState } from "react";

/** One send at a time: `run` drops a second one started while the first is on its way. */
export function useSending() {
  const [sending, setSending] = useState(false);
  const busy = useRef(false);

  async function run(send: () => Promise<void>): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    try {
      await send();
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  return { sending, run };
}
