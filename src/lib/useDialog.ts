"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// What a modal dialog owes keyboard and screen-reader users: focus moves into
// it when it opens, Tab and Shift+Tab stay inside, Escape closes it, and
// focus goes back to what opened it when it closes.
export function useDialog<T extends HTMLElement>(open: boolean, onClose: () => void, {
  initialFocus, focusContainer = false, trigger, portal = false,
}: { initialFocus?: RefObject<HTMLElement | null>; focusContainer?: boolean; trigger?: RefObject<HTMLElement | null>; portal?: boolean } = {}) {
  const ref = useRef<T>(null);
  const closing = useRef(onClose);
  useEffect(() => {
    closing.current = onClose;
  });
  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const before = trigger?.current ?? (document.activeElement as HTMLElement | null);
    const items = () => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)]
      .filter((x) => x.tabIndex >= 0 && !x.matches(":disabled") && x.getClientRects().length > 0);
    (focusContainer ? el : (initialFocus?.current ?? items()[0] ?? el)).focus({ preventScroll: true });
    // Full-screen viewers portal directly to the body. Keep the workspace
    // behind them out of focus order and the accessibility tree, and still.
    const overflow = document.body.style.overflow;
    const background = portal && el.parentElement === document.body
      ? [...document.body.children].filter((item): item is HTMLElement => item instanceof HTMLElement && item !== el && !item.inert && !item.matches("script, style, link"))
      : [];
    if (portal) document.body.style.overflow = "hidden";
    for (const item of background) item.inert = true;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closing.current();
        return;
      }
      if (e.key !== "Tab") return;
      const list = items();
      if (!list.length) return e.preventDefault();
      const first = list[0], last = list[list.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !el.contains(at))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !el.contains(at))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      for (const item of background) item.inert = false;
      if (portal) document.body.style.overflow = overflow;
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [focusContainer, initialFocus, open, portal, trigger]);
  return ref;
}
