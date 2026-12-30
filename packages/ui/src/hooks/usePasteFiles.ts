import { useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { OVERLAY_SELECTOR } from "../utils/overlay";
import { fileNameTime, isUnnamedPicture, pastedFiles } from "../utils/pastedFiles";

const FIELD = "input, textarea, select, [contenteditable]";
const NOTICE_MS = 6000;

/** Ctrl+V of a picture or files adds them to the message `root` writes, also
 *  when nothing has the focus. Without `add`, returns `reason` for a while
 *  after a paste, for the composer to show. */
export function usePasteFiles(
  root: RefObject<HTMLElement | null>,
  add: ((files: File[]) => void) | undefined,
  reason?: string,
): string | null {
  const { t } = useTranslation();
  const [refusedAt, setRefusedAt] = useState(0);

  function onPaste(e: ClipboardEvent) {
    const el = root.current;
    if (!el || e.defaultPrevented) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target || !el.contains(target)) {
      if (target?.closest(FIELD)) return;
      if ([...document.querySelectorAll(OVERLAY_SELECTOR)].some((o) => !o.contains(el))) return;
    }
    const files = pastedFiles(e.clipboardData);
    if (files.length === 0) return;
    e.preventDefault();
    if (!add) {
      setRefusedAt(Date.now());
      return;
    }
    setRefusedAt(0);
    add(files.map((f) => {
      if (!isUnnamedPicture(f)) return f;
      const name = `${t("composer.pasted_image", { when: fileNameTime(new Date()) })}.${f.name.split(".").pop()}`;
      return new File([f], name, { type: f.type, lastModified: f.lastModified });
    }));
  }

  const latest = useRef(onPaste);
  latest.current = onPaste;
  useEffect(() => {
    const listen = (e: ClipboardEvent) => latest.current(e);
    document.addEventListener("paste", listen);
    return () => document.removeEventListener("paste", listen);
  }, []);

  useEffect(() => {
    if (!refusedAt) return;
    const timer = setTimeout(() => setRefusedAt(0), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [refusedAt]);

  return refusedAt && !add ? reason ?? null : null;
}
