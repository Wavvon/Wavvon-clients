import { useEffect, useRef, useState } from "react";
import type { MicTestState } from "@wavvon/ui";
import { CAPTURE_SAMPLE_RATE, captureMic } from "../../platform/micCapture";

/**
 * "Prova": opens the microphone the way a voice session does and reports its
 * raw RMS level, for the bar behind the sensitivity line. The stream lives
 * only while testing and is always released.
 */
export function useWebMicTest(onStarted: () => void): MicTestState {
  const [testing, setTesting] = useState(false);
  const [level, setLevel] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  function stop() {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    void ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
    setLevel(0);
    setTesting(false);
  }

  async function start(inputDevice: string) {
    try {
      const stream = await captureMic(inputDevice || null);
      streamRef.current = stream;
      const ctx = new AudioContext({ sampleRate: CAPTURE_SAMPLE_RATE });
      ctxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      setTesting(true);
      onStarted();
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let sumSq = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sumSq += v * v;
        }
        setLevel(Math.sqrt(sumSq / buf.length));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      stop();
    }
  }

  useEffect(() => () => stop(), []);

  return { testing, level, onToggle: (inputDevice) => (testing ? stop() : void start(inputDevice)) };
}
