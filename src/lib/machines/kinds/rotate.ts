// Rotate / flip: a detented turntable seen from above. The platter turns the
// document a quarter at a time and clicks into the detent (a flip tool turns it
// over on its hinge instead). The tangerine index marks twelve o'clock.
import { P, SH, doc, eo, io, ph, pop, seg, tf, tx, type Def } from "../core";

const def: Def = {
  cyc: 1.5,
  css: `.mx-rotate .pt{border-radius:50%;background:repeating-radial-gradient(circle,var(--a1) 0 1px,var(--a2) 1px 3px);box-shadow:inset 0 0 0 1px var(--lo),inset 0 2px 0 var(--hi),0 2px 3px var(--lo),0 14px 22px -12px var(--sh)}
.mx-rotate .tk{left:160px;top:106px;width:1px;height:6px;margin:-82px 0 0 -.5px;background:rgba(255,255,255,.4);transform-origin:50% 82px}
.mx-rotate .ix{width:0;height:0;border:5px solid transparent;border-top:7px solid var(--ac);border-bottom:0}`,
  html: (v) => {
    let s = SH(66, 188, 188, 18) + P("nv", 72, 18, 176, 176, "", "border-radius:18px");
    for (let i = 0; i < 12; i++) s += `<i class="tk" style="transform:rotate(${i * 30}deg)"></i>`;
    s += P("pt", 90, 36, 140, 140, "pt", "", `<i style="left:${70 - 33}px;top:${70 - 44}px;width:66px;height:88px">${doc(v, 66, 88)}</i>`);
    s += P("ix", 155, 22, 0, 0) + P("lcd", 176, 198, 56, 14, "ct", "font-size:8px");
    return s + P("tag", 96, 198, 64, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const flip = /flip|mirror/.test(v.slug), coin = v.slug === "coin-flip";
    const turns = Math.floor(f.t / 1.5), c = ph(f, 1.5), m = io(seg(c, 0.25, 0.75));
    const click = Math.sin(Math.PI * seg(c, 0.75, 0.9)) * 2.5; // the detent's little settle
    const a = (turns + m) * 90 + (c > 0.75 ? -click : 0);
    const k = eo(f.k), sc = 0.92 + 0.08 * k;
    if (flip) tf(r.pt[0], `scale(${sc.toFixed(3)}) ${coin ? "scaleY" : "scaleX"}(${Math.cos(((turns + m) * Math.PI) / (coin ? 1 : 1)).toFixed(3)})`);
    else tf(r.pt[0], `rotate(${a.toFixed(2)}deg) scale(${sc.toFixed(3)})`);
    tx(r.ct[0], flip ? "⇋ 180°" : `${(((turns + Math.round(m)) * 90) % 360 + 360) % 360}°`);
    tx(r.tag[0], flip ? `⇋ ${v.to}` : `↻ 90° ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
