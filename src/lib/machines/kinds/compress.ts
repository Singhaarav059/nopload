// Compress: a bench press. The platen comes down in short strokes and the loose
// stack of the tool's documents squeezes flat while the size on the beam falls.
import { EDGE, P, SH, cl, eo, io, lerp, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const N = 7;
const def: Def = {
  cyc: 1.6,
  css: `.mx-compress .sl{left:96px;top:0;width:128px;height:4px;border-radius:1px;box-shadow:0 .5px 0 var(--lo),0 0 0 .5px var(--lo)}
.mx-compress .sl:after{content:"";position:absolute;left:6px;top:1px;width:14px;height:1.5px;background:var(--mk);opacity:.8}
.mx-compress .pl:after{content:"";position:absolute;left:8px;right:8px;bottom:-1px;height:1px;background:var(--lo)}`,
  html: (v) => {
    let s = SH(30, 188, 260, 18) + P("al", 32, 170, 256, 22, "", "border-radius:5px") + P("bed", 40, 172, 240, 3, "", "border-radius:2px");
    s += P("rod", 56, 40, 9, 132) + P("rod", 255, 40, 9, 132);
    for (let i = 0; i < N; i++) s += `<i class="sl" data-r="s" style="--mk:${v.mark};background:${EDGE[v.doc]}"></i>`;
    s += P("rod", 155, 44, 10, 80, "rod", "transform-origin:top");
    s += P("al pl", 46, 0, 228, 14, "pl", "border-radius:3px");
    s += P("nv", 40, 14, 240, 32, "", "border-radius:6px", P("lb", 14, 12, 60, 8, "", "color:rgba(255,255,255,.5)", "PRESS") + P("led", 82, 13, 5, 5, "led") + P("lcd", 170, 7, 62, 18, "sz", "font-size:9px"));
    s += P("sc", 46, 176, 4, 4) + P("sc", 270, 176, 4, 4);
    return s + P("tag", 116, 124, 88, 16, "tag", `--mk:${v.mark};text-align:center;opacity:0`);
  },
  draw: (r, f, v) => {
    const sq = io(cl(f.p)); // how flat the stack is
    const gap = lerp(7, 2.4, sq), top = 170 - 4 - (N - 1) * gap;
    const stroke = f.on ? Math.sin(Math.PI * seg(ph(f, 1.6), 0.15, 0.85)) : 0; // one press per cycle
    const rest = 60, contact = top - 14, lift = eo(seg(f.d, 0, 0.5));
    const y = lerp(lerp(rest, contact, f.on ? 0.35 + 0.65 * stroke : 0), rest, lift);
    const k = eo(f.k);
    r.s.forEach((e, i) => tf(e, xy((1 - k) * -150 + (1 - sq) * (((i * 37) % 7) - 3), top + i * gap, (1 - sq) * (((i * 53) % 5) - 2) * 0.6)));
    tf(r.pl[0], xy(0, y));
    tf(r.rod[0], `scaleY(${((y - 42) / 80).toFixed(3)})`);
    const a = 1.4 + v.seed * 6.2, b = a * (0.28 + v.seed * 0.2);
    tx(r.sz[0], lerp(a, b, sq).toFixed(2) + " MB");
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${b.toFixed(2)} MB  −${Math.round((1 - b / a) * 100)}%`);
    pop(r.tag[0], f.d);
  },
};
export default def;
