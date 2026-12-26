import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { lastMessageJump } from "../utils/messageJump";

/** This close to the end, in pixels, the reader is following the channel. */
const AT_END_PX = 60;

/** Where a message list stands. It opens at its end, or at `dividerRef` when
 *  there is unread, and stays at the end while rows arrive or grow (polls,
 *  images, link previews) until the reader scrolls up. */
export function useListPosition({
  containerRef,
  dividerRef,
  dividerId,
  searching,
  newestOwnId,
}: {
  containerRef: RefObject<HTMLElement | null>;
  dividerRef: RefObject<HTMLElement | null>;
  dividerId: string | null;
  searching: boolean;
  /** The newest message, when the reader wrote it. */
  newestOwnId: string | null;
}): () => void {
  const atEnd = useRef(true);
  const lastTop = useRef(0);
  const openedAt = useRef(performance.now());

  function toEnd() {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    lastTop.current = el.scrollTop;
  }

  // Growing content moves the end away without the reader doing anything, so
  // only a scroll upwards stops the following.
  function look() {
    const el = containerRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < AT_END_PX) atEnd.current = true;
    else if (el.scrollTop < lastTop.current - 1) atEnd.current = false;
    lastTop.current = el.scrollTop;
  }

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const follow = () => {
      look();
      if (atEnd.current) toEnd();
    };
    toEnd();
    const sizes = new ResizeObserver(follow);
    sizes.observe(el);
    for (const row of el.children) sizes.observe(row);
    const rows = new MutationObserver((changes) => {
      for (const c of changes) {
        for (const n of c.addedNodes) if (n instanceof Element) sizes.observe(n);
        for (const n of c.removedNodes) if (n instanceof Element) sizes.unobserve(n);
      }
      follow();
    });
    rows.observe(el, { childList: true });
    return () => {
      sizes.disconnect();
      rows.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!dividerId) return;
    const frame = requestAnimationFrame(() => {
      if (lastMessageJump() > openedAt.current) return;
      atEnd.current = false;
      dividerRef.current?.scrollIntoView({ block: "start" });
      const el = containerRef.current;
      if (el) lastTop.current = el.scrollTop;
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dividerId]);

  const searched = useRef(false);
  useLayoutEffect(() => {
    if (searched.current && !searching) {
      atEnd.current = true;
      toEnd();
    }
    searched.current = searching;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching]);

  const seenOwn = useRef(newestOwnId);
  useLayoutEffect(() => {
    if (newestOwnId && newestOwnId !== seenOwn.current && !dividerId) {
      atEnd.current = true;
      toEnd();
    }
    seenOwn.current = newestOwnId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newestOwnId]);

  return look;
}
