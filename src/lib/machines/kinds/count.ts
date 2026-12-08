// Count / measure / analyse: items ride under a measuring rule and a hand
// tally counter clicks once for each; its number wheels roll over.
import { P, SH, doc, pop, seg, tf, tx, xy, type Def } from "../core";

const GAP = 54, GATE = 132, DH = 14;
const def: Def = {
  cyc: 1,
  css: `.mx-count .bt{overflow:hidden;border-radius:6px;background:var(--r1);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 2px 3px var(--lo)}
.mx-count .rib{background:repeating-linear-gradient(90deg,#3B3E44 0 2px,transparent 2px 12px)}
.mx-count .ru{border-radius:2px;background:linear-gradient(#F4E9C8,#E6D8AE);box-shadow:inset 0 -1px 0 rgba(0,0,0,.12),0 1px 2px var(--lo)}
:root[data-theme=dark] .mx-count .ru{background:linear-gradient(#CFC6A8,#B9AF90)}
.mx-count .ru:before{content:"";position:absolute;left:2px;right:2px;top:0;height:6px;background:repeating-linear-gradient(90deg,#3A3528 0 1px,transparent 1px 5px);opacity:.6}
.mx-count .ru:after{content:"";position:absolute;left:2px;right:2px;top:0;height:9px;background:repeating-linear-gradient(90deg,#3A3528 0 1px,transparent 1px 25px);opacity:.7}
.mx-count .ring{border-radius:50%;border:6px solid var(--c3);background:none;box-shadow:inset 0 1px 0 var(--hi),0 2px 3px var(--lo)}
.mx-count .wn{overflow:hidden;border-radius:2px;background:#ECEAE4;box-shadow:inset 0 1px 2px rgba(0,0,0,.45)}
.mx-count .dg{left:0;width:100%;font:600 11px/${DH}px var(--font-geist-mono),ui-monospace,monospace;color:#16181B;text-align:center;white-space:pre}
.mx-count .bn{border-radius:4px 4px 2px 2px;background:linear-gradient(#F9A441,#E6830F);box-shadow:inset 0 1px 0 var(--hi),0 1px 1px var(--lo)}`,
  html: (v) => {
    let s = SH(8, 186, 300, 14);
    for (let i = 0; i < 5; i++) s += doc(v, 36, 46, 0, 108, "d");
    s += P("bt", 8, 154, 236, 12, "", "", P("rib", 0, 0, 260, 12, "rib")) + P("al", 4, 152, 16, 16, "", "border-radius:50%") + P("al", 232, 152, 16, 16, "", "border-radius:50%");
    s += P("ru", 14, 84, 230, 14) + P("rod", GATE - 1, 98, 2, 12);
    s += P("ring", 236, 128, 50, 50) + P("bn", 256, 24, 18, 14, "bn") + P("rod", 262, 36, 6, 12);
    let wheels = "";
    for (let i = 0; i < 4; i++) wheels += P("wn", 5 + i * 14, 10, 12, DH, "", "", P("dg", 0, 0, 12, DH * 11, "w", "", "0\n1\n2\n3\n4\n5\n6\n7\n8\n9\n0"));
    s += P("al", 226, 44, 76, 92, "", "border-radius:30px 30px 26px 26px", P("rb", 6, 6, 64, 34, "", "border-radius:6px", wheels));
    return s + P("tag", 230, 196, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const go = f.t * 54;
    tf(r.rib[0], xy(-(go % 12), 0));
    let press = 0;
    r.d.forEach((e, i) => {
      const x = ((go + i * GAP) % (GAP * 5)) - 40;
      const past = x + 18 - GATE;
      if (past > -6 && past < 10) press = Math.max(press, Math.sin(Math.PI * seg(past, -6, 10)));
      tf(e, xy(x, 0));
    });
    tf(r.bn[0], xy(0, press * 3));
    const total = 120 + Math.round(v.seed * 4000), n = f.d > 0 ? total : f.p * total;
    const digits = String(Math.floor(n)).padStart(4, "0").slice(-4);
    r.w.forEach((e, i) => {
      let d = +digits[i];
      if (i === 3) d += (n % 1) * 0.999; // the last wheel rolls smoothly
      tf(e, xy(0, -d * DH));
    });
    tx(r.tag[0], `${total.toLocaleString("en-US")} · ${v.from}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
