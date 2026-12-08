import { useEffect, useState } from "react";

// Keeps something that has just closed on the page for its exit (motion.css: [data-closing]), then lets
// it go: [mounted, closing]. The exit is ~65% of the entry (--m-short-out / --m-long-out); under reduced
// motion it goes at once. Opening again mid-exit simply keeps it.
export function usePresence(open: boolean, ms = 150): [boolean, boolean] {
  const [kept, setKept] = useState(open);
  if (open && !kept) setKept(true);
  useEffect(() => {
    if (open || !kept) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const id = setTimeout(() => setKept(false), still ? 0 : ms);
    return () => clearTimeout(id);
  }, [open, kept, ms]);
  return [open || kept, !open && kept];
}
