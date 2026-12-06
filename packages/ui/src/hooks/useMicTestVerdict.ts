import { useEffect, useRef, useState } from "react";
import { micTestVerdict, type MicTestVerdict } from "../utils/micTestVerdict";

/** Long enough that someone who pressed Test and said something has said it. */
export const VERDICT_AFTER_MS = 4000;

/** The verdict of the current mic test run, once there has been time to speak; null before, and when not testing. */
export function useMicTestVerdict(testing: boolean, level: number, gate: { enabled: boolean; threshold: number }): MicTestVerdict | null {
  const [peak, setPeak] = useState(0);
  const [longEnough, setLongEnough] = useState(false);
  const peakRef = useRef(0);

  useEffect(() => {
    peakRef.current = 0;
    setPeak(0);
    setLongEnough(false);
    if (!testing) return;
    const timer = setTimeout(() => setLongEnough(true), VERDICT_AFTER_MS);
    return () => clearTimeout(timer);
  }, [testing]);

  useEffect(() => {
    if (testing && level > peakRef.current) {
      peakRef.current = level;
      setPeak(level);
    }
  }, [testing, level]);

  return testing && longEnough ? micTestVerdict(peak, gate) : null;
}
