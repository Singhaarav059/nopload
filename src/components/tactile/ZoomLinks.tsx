"use client";

import { useEffect } from "react";

// Moving into a tool feels like zooming into its object (docs/design/tactile):
// a link marked data-zoom names itself "tk-zoom" the moment it's followed, and
// the tool page's opened sheet carries the same name (bench.css), so the
// browser's cross-document view transition grows the one into the other.
// Where view transitions aren't supported the page simply loads; with reduced
// motion nothing is named and bench.css turns the transition off.
export function ZoomLinks() {
  // The page is up: from now on, things that appear may come into focus (motion.css, data-live), while
  // everything on the first screen stayed still for the first paint.
  useEffect(() => {
    document.documentElement.dataset.live = "";
  }, []);
  useEffect(() => {
    if (typeof CSS === "undefined" || !CSS.supports("view-transition-name: a")) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || still.matches) return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[data-zoom]");
      if (!a || a.target === "_blank" || a.origin !== location.origin) return;
      // one element at a time may carry a name, or the transition is dropped
      document.querySelectorAll<HTMLElement>("[data-zooming]").forEach((el) => {
        el.style.viewTransitionName = "";
        delete el.dataset.zooming;
      });
      a.style.viewTransitionName = "tk-zoom";
      a.dataset.zooming = "";
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
