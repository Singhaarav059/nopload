"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

// The highlight of a segmented control, tab list or choice list, as one object that slides to the chosen
// option (motion.css, .m-glide). Put <Glide /> first inside the group and give the group "m-glide-host";
// the chosen option itself draws no background. It moves by transform only: it takes the new option's
// size at once and starts scaled to the old one (FLIP), from wherever it is on screen, so a quick second
// pick retargets instead of jumping. 220 ms, eased out, no overshoot; under reduced motion it just moves.
const CHOSEN = '[aria-checked="true"], [aria-selected="true"]';

function place(el: HTMLElement | null, animate: boolean) {
  const group = el?.parentElement;
  if (!el || !group) return;
  const on = group.querySelector<HTMLElement>(`:scope > ${CHOSEN.split(", ").join(", :scope > ")}`);
  if (!on) {
    el.style.opacity = "0";
    return;
  }
  const was = el.style.opacity === "1" ? el.getBoundingClientRect() : null;
  el.getAnimations().forEach((a) => a.cancel());
  const at = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  el.style.width = `${on.offsetWidth}px`;
  el.style.height = `${on.offsetHeight}px`;
  el.style.transform = at;
  el.style.opacity = "1";
  if (!animate || !was || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const now = el.getBoundingClientRect();
  const dx = was.left - now.left, dy = was.top - now.top;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(was.width - now.width) < 0.5) return;
  el.animate(
    [{ transform: `translate(${on.offsetLeft + dx}px, ${on.offsetTop + dy}px) scale(${was.width / now.width}, ${was.height / now.height})` }, { transform: at }],
    { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  );
}

export function Glide({ className = "" }: { className?: string }) {
const ref = useRef<HTMLSpanElement>(null);

  // After every render: the choice may have changed.
  useLayoutEffect(() => place(ref.current, true));
  // A resize (window, font, panel) re-places it without motion.
  useEffect(() => {
    const el = ref.current;
    const group = el?.parentElement;
    if (!group || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => place(el, false));
    ro.observe(group);
    return () => ro.disconnect();
  }, []);

  return <span ref={ref} aria-hidden className={`m-glide ${className}`} />;
}
