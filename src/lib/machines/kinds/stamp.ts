// Sign / stamp / number: a stamping arm. Each page slides under the head, the
// rubber comes down and leaves its mark (a signature, a seal or a number), and
// the page moves on to the stack.
import { P, SH, doc, eo, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const def: Def = {
  cyc: 1.7,
  css: `.mx-stamp .ink{color:var(--mk);opacity:.85}
.mx-stamp .ink svg{width:100%;height:100%;overflow:visible}
.mx-stamp .ink path{fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.mx-stamp .seal{border:1.5px solid currentColor;border-radius:3px;font-size:7px;display:flex;align-items:center;justify-content:center}
.mx-stamp .pd{border-radius:2px 2px 4px 4px;background:linear-gradient(#2F3135,#1B1C1F)}`,
  html: (v) => {
    const sign = /sign/.test(v.slug), num = /number|bates|date|header/.test(v.slug);
    const mark = sign ? `<svg viewBox="0 0 40 14"><path d="M2 10c4-8 6-8 6-2s3 4 6-3 2 7 6 3 4-6 6-2 4 2 12-3"/></svg>` : `<i class="seal" style="inset:0">${num ? "001" : "AK"}</i>`;
    let s = SH(30, 186, 260, 14) + P("al", 34, 166, 252, 22, "", "border-radius:5px", P("lcd", 186, 4, 56, 14, "ct", "font-size:7.5px"));
    for (let i = 0; i < 3; i++) s += P("", 214, 104 - i * 2, 62, 62, "pile", "", doc(v, 52, 60, 0, 0) + P("ink", 10, 34, 32, 12, "", "", mark));
    s += P("", 0, 0, 0, 0, "pg", "", doc(v, 52, 60, 0, 0) + P("ink", 10, 34, 32, 12, "ink", "", mark));
    s += P("rod", 54, 30, 8, 138) + P("nv", 40, 22, 118, 18, "", "border-radius:5px", P("led", 10, 6.5, 5, 5, "led"));
    s += P("", 0, 0, 0, 0, "hd", "", P("rod", 124, 38, 8, 40) + P("rb", 114, 76, 28, 16, "", "border-radius:4px") + P("pd", 110, 90, 36, 8));
    return s + P("tag", 196, 40, 78, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const n = 4 + v.n * 2, done = Math.min(n, Math.floor(f.p * n));
    const c = f.on ? ph(f, 1.7) : 0;
    const inx = io(seg(c, 0, 0.3)), down = Math.sin(Math.PI * seg(c, 0.34, 0.62)), outx = io(seg(c, 0.68, 1));
    tf(r.hd[0], xy(0, down * 30));
    tf(r.pg[0], xy(lerp(lerp(-60, 102, inx), 214, outx), lerp(104, 104 - Math.min(3, done) * 2, outx)));
    op(r.pg[0], f.on ? 1 : 0);
    op(r.ink[0], c > 0.48 ? 1 : 0);
    r.pile.forEach((e, i) => op(e, i < Math.min(3, done + (f.d > 0 ? 1 : 0)) ? 1 : 0));
    tx(r.ct[0], `${done}/${n}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${n} × ✓ ${v.to}`);
    pop(r.tag[0], f.d);
    tf(r.hd[0], xy(0, down * 30 * (1 - eo(f.d))));
  },
};
export default def;
