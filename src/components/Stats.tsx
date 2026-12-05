"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { trackView } from "@/lib/stats";

// Counts a page view on arrival and on each move to another page (src/lib/stats.ts).
export function Stats() {
  const path = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (!path) return;
    trackView(path, first.current);
    first.current = false;
  }, [path]);
  return null;
}
