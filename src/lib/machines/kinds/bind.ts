// Assemble to PDF: a bookbinder. Loose pages slide in and stack against the
// spine guide, the stitching head runs down the spine leaving stitches, and the
// cover board closes over the bound book.
import { P, SH, doc, eo, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const X = 104, Y = 48, W = 104, H = 132;
const def: Def = {
  cyc: 1.2,
  css: `.mx-bind .stc{background:repeating-linear-gradient(var(--n2) 0 6px,transparent 6px 11px);width:2px;transform-origin:top}
.mx-bind .cv{border-radius:2px 4px 4px 2px;background:linear-gradient(90deg,#3B3F46,#2E3238);box-shadow:inset 3px 0 0 rgba(0,0,0,.25),inset 0 1px 0 rgba(255,255,255,.12),0 2px 4px var(--lo);transform-origin:0 50%}
`,
  html: (v) => {
    let s = SH(70, 188, 190, 14) + P("al", 74, 182, 172, 10, "", "border-radius:4px") + P("st", X - 10, Y - 6, 6, H + 14, "", "border-radius:2px");
    for (let i = 0; i < 4; i++) s += doc(v, W, H, X, Y, "pg");
    s += P("stc", X + 7, Y + 4, 2, H - 8, "stc");
    s += P("cv", X - 2, Y - 2, W + 4, H + 4, "cv");
    s += P("rod", X - 26, 20, 6, H + 34, "", "border-radius:3px") + P("rb", X - 32, 12, 18, 10, "", "border-radius:3px");
    s += P("nv", X - 32, 0, 46, 16, "hd", "border-radius:4px", P("led", 8, 5.5, 5, 5, "led") + P("st", 36, 4, 4, 8, "", "border-radius:1px"));
    return s + P("lcd", 226, 160, 60, 14, "ct", "font-size:7.5px") + P("tag", 222, 136, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const n = 2 + v.n, inn = f.p * 4;
    r.pg.forEach((e, i) => { const k = eo(seg(inn - i, 0, 1)); tf(e, xy(lerp(-150, -i * 0.6, k), -i * 0.6, (1 - k) * -6)); });
    const stitched = Math.min(1, f.p * 1.1);
    tf(r.stc[0], `scaleY(${stitched.toFixed(3)})`);
    const c = ph(f, 1.2), bob = f.on ? Math.sin(Math.PI * seg(c, 0.3, 0.7)) : 0;
    const park = eo(seg(f.d, 0, 0.4));
    tf(r.hd[0], xy(0, lerp(Y - 4 + stitched * (H - 8), 22, park), 0, 1 - bob * 0.06));
    const shut = io(seg(f.d, 0.25, 0.75));
    tf(r.cv[0], `perspective(400px) rotateY(${lerp(-88, 0, shut).toFixed(1)}deg)`);
    op(r.cv[0], shut > 0 ? 1 : 0);
    tx(r.ct[0], `${Math.min(n, Math.ceil(f.p * n))} PG ${v.to}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${n} PG · ${v.to}`);
    pop(r.tag[0], f.d, 0.6);
  },
};
export default def;
