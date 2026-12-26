let jumpedAt = -Infinity;

/** When a message was last scrolled to, on the `performance.now()` clock. */
export const lastMessageJump = (): number => jumpedAt;

/** Shows a message of the open list and marks it for a moment. False when it
 *  is not in the list. */
export function scrollToMessage(id: string): boolean {
  const el = document.getElementById(`msg-${id}`);
  if (!el) return false;
  jumpedAt = performance.now();
  el.scrollIntoView({ block: "center" });
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 1200);
  return true;
}
