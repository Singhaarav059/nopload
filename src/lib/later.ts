// Runs background work (the offline warm-up) only once the page has fully settled: after the load event, an
// idle moment and a few quiet seconds, so it never competes with the first paint or the first tap on a slow
// phone. Returns a cancel function.
export function afterSettle(fn: () => void, quietMs = 4000): () => void {
  let dead = false, timer = 0, idle = 0;
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const go = () => { if (dead) return; timer = window.setTimeout(() => { if (dead) return; if (ric) idle = ric(() => !dead && fn(), { timeout: 10000 }); else fn(); }, quietMs); };
  if (document.readyState === "complete") go(); else addEventListener("load", go, { once: true });
  return () => { dead = true; clearTimeout(timer); removeEventListener("load", go); if (idle) (window as unknown as { cancelIdleCallback?: (n: number) => void }).cancelIdleCallback?.(idle); };
}
