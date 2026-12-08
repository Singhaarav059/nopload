// Split: a rotary trimmer. The rail moves to each cut line, the blade carriage
// runs down it, and the parts slide apart on the bed.
import { P, SH, doc, eo, io, lerp, ph, pop, seg, tf, tx, xy, type Def } from "../core";

const W = 50, Y = 64;
const def: Def = {
  cyc: 1.4,
  css: `.mx-split .ru{background:repeating-linear-gradient(90deg,var(--mut) 0 1px,transparent 1px 8px) 0 0/100% 5px no-repeat,repeating-linear-gradient(90deg,var(--mut) 0 1px,transparent 1px 40px) 0 0/100% 9px no-repeat;opacity:.55}
.mx-split .bl{border-radius:50%;background:radial-gradient(circle,var(--ac) 0 2.5px,var(--c2) 3px 8px,var(--c4) 9px);box-shadow:0 1px 1px var(--lo)}`,
  html: (v) => {
    const x0 = 160 - (v.n * W) / 2;
    let s = SH(18, 184, 284, 16) + P("al", 20, 150, 280, 38, "", "border-radius:6px") + P("bed", 28, 46, 264, 112, "", "border-radius:3px") + P("ru", 32, 48, 256, 10);
    for (let i = 0; i < v.n; i++) s += doc(v, W, 68, x0 + i * W, Y, "d");
    s += P("st", 0, 38, 10, 128, "rl", "border-radius:3px");
    s += P("nv", -8, 0, 26, 26, "ca", "border-radius:5px", P("bl", 5, 5, 16, 16));
    return s + P("lcd", 236, 160, 54, 16, "ct", "font-size:8px") + P("tag", 124, 148, 72, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const n = v.n, cuts = n - 1, x0 = 160 - (n * W) / 2;
    const at = Math.min(cuts - 1, Math.floor(f.p * cuts)), done = f.d > 0 ? cuts : Math.min(cuts, Math.floor(f.p * cuts + 0.02));
    const part = (i: number) => { let o = 0; for (let j = 0; j < cuts; j++) if (j < done) o += i > j ? 5 : -5; return o; };
    r.d.forEach((e, i) => tf(e, xy(part(i) * eo(seg(f.k, 0, 1)), 0)));
    const cx = x0 + (at + 1) * W + part(at) / 2 + 2.5;
    const c = ph(f, 1.4), run = f.on ? io(seg(c, 0.1, 0.8)) : 0;
    const park = eo(seg(f.d, 0, 0.6));
    const x = lerp(cx, 280, park);
    tf(r.rl[0], xy(x - 5, 0));
    tf(r.ca[0], xy(x - 5, lerp(lerp(38, 140, run), 60, park)));
    tx(r.ct[0], `${Math.min(cuts, done)}/${cuts}`);
    tx(r.tag[0], `${n} × ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
