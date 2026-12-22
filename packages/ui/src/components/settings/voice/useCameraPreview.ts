import { useEffect, useRef, useState } from "react";
import { BackgroundProcessor, type BackgroundMode } from "../../../utils/backgroundProcessor";

/**
 * A live preview of the chosen camera with the chosen background, for the
 * small swatch beside the webcam menu. The camera is released when the page
 * leaves, so its light goes off. Asking for the camera is the swatch's job,
 * never the page's on open: a prompt nobody asked for is the wrong first
 * impression.
 */
export function useCameraPreview(device: string, mode: BackgroundMode, source: string | null) {
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [bgActive, setBgActive] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsPermission, setNeedsPermission] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const rawRef = useRef<MediaStream | null>(null);
  const procRef = useRef<BackgroundProcessor | null>(null);
  const outRef = useRef<MediaStream | null>(null);
  const effectQueue = useRef<Promise<void>>(Promise.resolve());
  const allowed = useRef(false);
  // Bumped by every stop: a getUserMedia that resolves after a newer start or
  // after unmount must release its camera instead of leaving it on.
  const genRef = useRef(0);
  // The background chosen now: a camera that opens after the user picked one
  // applies that choice, not the one the page opened with.
  const chosen = useRef({ mode, source });
  chosen.current = { mode, source };

  function show(stream: MediaStream | null) {
    if (!videoRef.current) return;
    videoRef.current.srcObject = stream;
    void videoRef.current.play().catch(() => {});
  }

  function stop() {
    genRef.current++;
    procRef.current?.stop();
    procRef.current = null;
    outRef.current = null;
    rawRef.current?.getTracks().forEach((t) => t.stop());
    rawRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setPreviewing(false);
    setBgActive(null);
  }

  async function refresh(): Promise<boolean> {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all.filter((d) => d.kind === "videoinput");
      setCameras(cams);
      const locked = cams.length > 0 && cams.every((d) => !d.label);
      setNeedsPermission(locked);
      return locked;
    } catch {
      setCameras([]);
      return false;
    }
  }

  function applyEffect(m: BackgroundMode, src: string | null) {
    const gen = genRef.current;
    effectQueue.current = effectQueue.current
      .then(async () => {
        const raw = rawRef.current;
        if (gen !== genRef.current || !raw) return;
        let proc = procRef.current;
        if (m === "none") {
          await proc?.setMode("none");
          show(raw);
          setBgActive(null);
          return;
        }
        if (!proc) {
          proc = new BackgroundProcessor(raw);
          const out = await proc.start(m, src);
          if (gen !== genRef.current) {
            proc.stop();
            return;
          }
          procRef.current = proc;
          outRef.current = out;
        } else {
          await proc.setMode(m, src);
          if (gen !== genRef.current) return;
        }
        // The processor falls back to raw video when segmentation can't load.
        setBgActive(proc.activeMode !== "none");
        show(outRef.current);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }

  async function start(devId: string) {
    setError(null);
    stop();
    const gen = genRef.current;
    try {
      const raw = await navigator.mediaDevices.getUserMedia({
        video: devId ? { deviceId: { exact: devId } } : true,
        audio: false,
      });
      if (gen !== genRef.current) {
        raw.getTracks().forEach((t) => t.stop());
        return;
      }
      rawRef.current = raw;
      show(raw);
      setPreviewing(true);
      void refresh();
      applyEffect(chosen.current.mode, chosen.current.source);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function grant() {
    allowed.current = true;
    setNeedsPermission(false);
    await start(device);
  }

  useEffect(() => {
    void refresh().then((locked) => {
      if (!locked) {
        allowed.current = true;
        void start(device);
      }
    });
    navigator.mediaDevices?.addEventListener?.("devicechange", refresh);
    return () => {
      navigator.mediaDevices?.removeEventListener?.("devicechange", refresh);
      stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (allowed.current) void start(device);
  }, [device]); // eslint-disable-line react-hooks/exhaustive-deps

  const firstFx = useRef(true);
  useEffect(() => {
    if (firstFx.current) {
      firstFx.current = false;
      return;
    }
    if (rawRef.current) applyEffect(mode, source);
  }, [mode, source]); // eslint-disable-line react-hooks/exhaustive-deps

  return { videoRef, cameras, previewing, needsPermission, grant, error, bgActive };
}
