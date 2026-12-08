// Compare / diff: a light table. The second version slides over the first on
// the lit glass, and each difference gets a box drawn round it.
import { P, SH, doc, eo, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const MARKS: [number, number, number, number][] = [[118, 62, 44, 12], [150, 96, 34, 10], [120, 128, 52, 12], [156, 150, 26, 10], [124, 80, 22, 8]];
const def: Def = {
  cyc: 2.6,
  css: `.mx-compare .lt{border-radius:4px;background:#F7F6F1;box-shadow:inset 0 0 0 1px var(--lo),inset 0 2px 6px -2px var(--sh)}
:root[data-theme=dark] .mx-compare .lt{background:#D9D6CE}
.mx-compare .bx{border:1.5px solid var(--n2);border-radius:2px}
.mx-compare .b2{opacity:.55;mix-blend-mode:multiply}`,
  html: (v) => {
    let s = SH(24, 186, 272, 14) + P("al", 26, 18, 268, 170, "", "border-radius:9px", P("lcd", 194, 150, 56, 14, "ct", "font-size:7.5px") + P("led", 20, 154.5, 5, 5, "led")) + P("lt", 38, 28, 244, 132);
    s += doc(v, 92, 120, 100, 34, "a") + doc(v, 92, 120, 100, 34, "b", "b2");
    for (const [x, y, w, h] of MARKS) s += P("bx", x - 3, y - 3, w + 6, h + 6, "bx");
    return s + P("tag", 196, 196, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const c = f.on ? ph(f, 2.6) : 1;
    const over = f.d > 0 ? 1 : io(seg(c, 0, 0.35)) - io(seg(c, 0.85, 1)) * 0.6;
    tf(r.b[0], xy(lerp(130, 6, over), lerp(-6, 4, over), lerp(4, 0.6, over)));
    tf(r.a[0], xy(lerp(-40, -6, eo(f.k)), 0));
    const found = Math.min(MARKS.length, Math.round(f.p * MARKS.length));
    r.bx.forEach((e, i) => { const k = i < found && over > 0.9 ? 1 : 0; op(e, k); tf(e, `scale(${k ? 1 : 1.3})`); });
    tx(r.ct[0], `Δ ${found}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `Δ ${MARKS.length} · ${v.from}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
