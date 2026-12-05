// The full editors (Doc, Sheet, Slides, Photo, Redact, Video frames, CSV) fill one screen:
// the editor's box is as tall as the window under the site's header (and above the phone's
// tab bar), as wide as the content column beside the menu (up to 1400 px, breaking out of the
// tool page's narrower column), and the page scrolls once to put it there. Only the panels
// inside scroll.
import { useEffect, useState, type RefObject } from "react";

const PHONE = "(max-width: 767px)";

export function useEdFit(ref: RefObject<HTMLElement | null>): boolean {
  const [phone, setPhone] = useState(() => typeof matchMedia !== "undefined" && matchMedia(PHONE).matches);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mq = matchMedia(PHONE);
    const header = () => document.querySelector("[data-site-header]")?.getBoundingClientRect().height ?? 0;
    const fit = () => {
      const tab = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tabbar-h")) || 0;
      // innerHeight, not the visual viewport: a phone's keyboard coming up doesn't squash the editor.
      el.style.setProperty("--ed-h", `${Math.max(380, Math.floor(innerHeight - header() - tab - 16))}px`);
      // The width: the content column (main, beside the menu), less a gutter each side.
      const parent = el.parentElement;
      const col = (document.getElementById("main") ?? document.documentElement).getBoundingClientRect();
      if (parent && !mq.matches) {
        const right = Math.min(col.right, document.documentElement.clientWidth), avail = right - col.left - 48;
        const w = Math.max(parent.clientWidth, Math.min(1400, Math.floor(avail)));
        const left = col.left + (right - col.left - w) / 2 - parent.getBoundingClientRect().left;
        el.style.setProperty("--ed-w", `${w}px`);
        el.style.setProperty("--ed-ml", `${Math.round(left)}px`);
      } else { el.style.removeProperty("--ed-w"); el.style.removeProperty("--ed-ml"); }
      setPhone(mq.matches);
    };
    fit();
    // Once, when the editor opens: the page scrolls to put it right under the header (not when
    // the visitor has already scrolled past it).
    const raf = requestAnimationFrame(() => {
      fit();
      const top = Math.round(el.getBoundingClientRect().top + scrollY - header() - 8);
      if (top > scrollY + 2) scrollTo({ top, behavior: "instant" as ScrollBehavior });
    });
    const ro = new ResizeObserver(fit);
    if (el.parentElement) ro.observe(el.parentElement);
    addEventListener("resize", fit);
    mq.addEventListener("change", fit);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); removeEventListener("resize", fit); mq.removeEventListener("change", fit); };
  }, [ref]);
  return phone;
}
