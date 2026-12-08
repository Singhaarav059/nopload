// Design generators (palettes, gradients, shadows, CSS): a paint fan deck. The
// chips fan out on their rivet as the values are mixed; at the end one chip
// is pulled out with its value.
import { P, SH, eo, io, lerp, pop, seg, tf, tx, xy, type Def } from "../core";

const N = 6, PX = 160, PY = 178;
const def: Def = {
  cyc: 2.4,
  css: `.mx-mixer .cp{width:30px;height:128px;margin-left:-15px;border-radius:3px;background:var(--pp);box-shadow:0 0 0 .5px var(--lo),0 2px 4px -1px var(--cs);transform-origin:50% 120px}
.mx-mixer .cp b{left:3px;right:3px;top:3px;height:62px;border-radius:2px}
.mx-mixer .cp s{left:5px;width:14px;top:72px;height:2px;border-radius:1px;background:var(--ln)}
.mx-mixer .rv{border-radius:50%;background:radial-gradient(circle at 40% 35%,var(--c2),var(--c3) 60%,var(--c4));box-shadow:0 1px 2px var(--sh)}`,
  html: (v) => {
    let s = SH(70, 186, 180, 14) + P("al", 74, 170, 172, 18, "", "border-radius:5px", P("lcd", 102, 2, 62, 14, "ct", "font-size:7.5px"));
    for (let i = 0; i < N; i++) {
      const k = 15 + i * 15; // light to deep shades of the family's paint
      s += P("cp", PX, PY - 120, 30, 128, "c", "", `<b style="background:color-mix(in oklab,${v.mark} ${100 - k + 15}%,${i < 3 ? "#FFFFFF" : "#16181B"} ${Math.abs(k - 52)}%)"></b><s></s><s style="top:78px;width:10px"></s>`);
    }
    s += P("rv", PX - 5, PY - 5, 10, 10);
    return s + P("tag", 206, 40, 80, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const spread = io(Math.min(1, f.p * 1.2)) * 0.85 + 0.15, breathe = f.on ? Math.sin(f.t * 2.6) * 2 : 0;
    const pick = 3, pull = eo(seg(f.d, 0.2, 0.7));
    r.c.forEach((e, i) => {
      const a = (i - (N - 1) / 2) * 16 * spread + breathe * (i - 2.5) * 0.3;
      tf(e, i === pick ? `${xy(lerp(0, 52, pull), lerp(0, -18, pull))} rotate(${lerp(a, 14, pull).toFixed(2)}deg)` : `rotate(${a.toFixed(2)}deg)`);
    });
    const hex = v.mark.toUpperCase();
    tx(r.ct[0], `${Math.round(spread * N)} / ${N}`);
    tx(r.tag[0], hex);
    pop(r.tag[0], f.d, 0.55);
  },
};
export default def;
