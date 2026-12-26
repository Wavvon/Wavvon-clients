import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

const SLOW_MS = 5000;

/** Shown while a hub is asked. One that is down takes a while to give up on,
 *  so after a few seconds it says what the wait is about. */
export function HubWait() {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return <p className="muted" role="status">{t(slow ? "identity.hub_wait.slow" : "identity.hub_wait.asking")}</p>;
}
