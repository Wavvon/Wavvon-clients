/** How long the card for all hubs is waited for from the home hubs. */
export const PROFILE_PULL_MS = 4_000;

/** Resolves when `work` ends, well or not, or after `ms`: for what is better
 *  had first but must not hold the user up. */
export function within(work: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    work.catch(() => undefined).finally(() => { clearTimeout(timer); resolve(); });
  });
}
