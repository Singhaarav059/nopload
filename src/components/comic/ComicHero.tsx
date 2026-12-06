"use client";

import { useEffect, useRef } from "react";
import { ArrowDown } from "lucide-react";
import { Check, Film, Halftone, Photo, Scissors, Sheet, Splash } from "./ink";

type Props = { title: string; subtitle: string; cta: string; ctaHref: string; p1: string; p2: string; p3: string; bubble: string; scroll: string };

// The home page's opening: a comic told by scrolling. A messy file arrives, the tool goes to work, a clean file
// comes back and says nothing left the device. Scrolling moves the story (scrubbed, not timed); with reduced
// motion, or before the script is in, the panels are a plain strip you can read in order.
export function ComicHero({ title, subtitle, cta, ctaHref, p1, p2, p3, bubble, scroll }: Props) {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let dead = false;
    let undo = () => {};
    (async () => {
      const [{ default: gsap }, { ScrollTrigger }] = await Promise.all([import("gsap"), import("gsap/ScrollTrigger")]);
      if (dead) return;
      gsap.registerPlugin(ScrollTrigger);
      const ctx = gsap.context(() => {
        const panels = gsap.utils.toArray<HTMLElement>(".comic-panel", el);
        gsap.set(panels.slice(1), { xPercent: 112, rotate: 5 });
        const tl = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: {
            trigger: el, start: "top 60px", end: "bottom bottom", scrub: 0.35,
            onUpdate: (self) => el.setAttribute("data-step", String(Math.min(3, Math.floor(self.progress * 3.4)))),
          },
        });
        for (let i = 1; i < panels.length; i++) {
          const at = (i - 1) * 1.2;
          tl.to(panels[i], { xPercent: 0, rotate: 0, duration: 1, ease: "power2.out" }, at);
          tl.to(panels[i - 1], { scale: 0.93, rotate: -2.5, opacity: 0.35, duration: 1 }, at);
          const splash = panels[i].querySelector("[data-splash]");
          if (splash) tl.fromTo(splash, { scale: 0.15, transformBox: "fill-box", transformOrigin: "50% 50%" }, { scale: 1, duration: 0.8, ease: "back.out(1.6)" }, at + 0.35);
        }
        const tool = panels[2]?.querySelector("[data-tool]");
        if (tool) tl.fromTo(tool, { x: -120, rotate: -14, transformBox: "fill-box", transformOrigin: "50% 50%" }, { x: 0, rotate: 0, duration: 0.9, ease: "power2.out" }, 1.45);
        const check = panels[3]?.querySelector("[data-check]");
        if (check) tl.fromTo(check, { scale: 0, rotate: -50, transformBox: "fill-box", transformOrigin: "50% 50%" }, { scale: 1, rotate: 0, duration: 0.6, ease: "back.out(2.4)" }, 3.05);
        const bub = panels[3]?.querySelector(".comic-bubble");
        if (bub) tl.fromTo(bub, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, 3.2);
        tl.to({}, { duration: 0.5 });
        el.setAttribute("data-live", "");
      }, el);
      undo = () => { ctx.revert(); el.removeAttribute("data-live"); el.removeAttribute("data-step"); };
    })();
    return () => { dead = true; undo(); };
  }, []);

  const cut = title.lastIndexOf(" ");
  return (
    <section ref={root} className="comic" aria-labelledby="comic-title" data-web-only data-step="0">
      <noscript><style>{".comic{height:auto!important}.comic-stage{position:static!important;height:auto!important}.comic-panels{display:grid!important;gap:20px}.comic-panel{position:relative!important;inset:auto!important;transform:none!important;visibility:visible!important}"}</style></noscript>
      <div className="comic-stage">
        <ol className="comic-panels">
          <li className="comic-panel comic-title-panel">
            <div className="comic-copy">
              <h1 id="comic-title" className="comic-title">{cut > 0 ? <>{title.slice(0, cut + 1)}<mark>{title.slice(cut + 1)}</mark></> : <mark>{title}</mark>}</h1>
              <p className="comic-lede">{subtitle}</p>
              <a href={ctaHref} className="btn btn-primary btn-lg comic-cta">{cta}<ArrowDown size={18} aria-hidden /></a>
            </div>
            <svg className="comic-art" viewBox="0 0 480 360" role="img" aria-label="" aria-hidden>
              <Halftone id="ht0" />
              <rect width={480} height={360} fill="url(#ht0)" />
              <g transform="translate(-20 20) rotate(-8 240 180) scale(0.78)"><Sheet s={1} /></g>
              <g transform="translate(150 -10) rotate(7 240 180) scale(0.62)"><Photo big={false} /></g>
              <g transform="translate(40 120) scale(0.62)"><Film long={false} /></g>
            </svg>
          </li>
          <li className="comic-panel">
            <svg className="comic-art" viewBox="0 0 480 360" aria-hidden>
              <Halftone id="ht1" />
              <rect width={480} height={360} fill="url(#ht1)" />
              <Sheet messy r={-5} />
            </svg>
            <div className="comic-copy"><p className="comic-cap"><b>1</b>{p1}</p></div>
          </li>
          <li className="comic-panel">
            <svg className="comic-art" viewBox="0 0 480 360" aria-hidden>
              <Halftone id="ht2" />
              <rect width={480} height={360} fill="url(#ht2)" />
              <Splash />
              <g transform="translate(60 10) scale(0.82)"><Sheet messy s={0.92} /></g>
              <g data-tool><Scissors /></g>
            </svg>
            <div className="comic-copy"><p className="comic-cap"><b>2</b>{p2}</p></div>
          </li>
          <li className="comic-panel">
            <svg className="comic-art" viewBox="0 0 480 360" aria-hidden>
              <Halftone id="ht3" />
              <rect width={480} height={360} fill="url(#ht3)" />
              <Sheet s={0.92} />
              <g data-check><Check cx={352} cy={92} /></g>
            </svg>
            <div className="comic-copy">
              <p className="comic-cap"><b>3</b>{p3}</p>
              <p className="comic-bubble" role="note">{bubble}</p>
            </div>
          </li>
        </ol>
        <div className="comic-nav" aria-hidden>
          <span className="comic-dots">{[0, 1, 2, 3].map((i) => <i key={i} data-i={i} />)}</span>
          <span className="comic-scroll">{scroll}</span>
        </div>
      </div>
    </section>
  );
}
