// Archive (zip, unzip, list): a vacuum sealer. The files go into the pouch,
// the air is drawn out as the bar clamps, and the seal is pressed at the end.
// Unzipping runs it the other way: the seal is cut and the files come out.
import { P, SH, doc, eo, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const def: Def = {
  cyc: 1.2,
  css: `.mx-archive .pu{border-radius:6px;background:rgba(236,238,241,.38);box-shadow:inset 0 0 0 1px rgba(255,255,255,.7),inset 0 0 0 1.5px var(--lo),0 3px 6px -2px var(--cs);transform-origin:50% 100%}
.mx-archive .pu:after{content:"";position:absolute;left:8px;top:6px;width:30%;height:2px;border-radius:1px;background:rgba(255,255,255,.75)}
.mx-archive .sl{height:4px;border-radius:1px;background:repeating-linear-gradient(90deg,var(--r1) 0 3px,transparent 3px 5px)}
.mx-archive .bar{border-radius:5px}`,
  html: (v) => {
    let s = SH(26, 186, 268, 16) + P("al", 30, 140, 260, 46, "", "border-radius:10px", P("lcd", 168, 14, 70, 16, "ct", "font-size:7.5px") + P("led", 22, 19.5, 5, 5, "led"));
    s += P("rb", 40, 132, 240, 10, "", "border-radius:3px");
    for (let i = 0; i < 3; i++) s += doc({ ...v, doc: v.doc === "parcel" ? "paper" : v.doc }, 52, 64, 96 + i * 44, 60, "f");
    s += P("pu", 84, 40, 152, 96, "pu") + P("sl", 92, 46, 136, 4, "sl");
    s += P("nv bar", 76, 0, 168, 16, "bar");
    return s + P("tag", 40, 196, 80, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const out = /extract|unzip/.test(v.slug), k = out ? 1 - f.p : f.p, n = 6 + Math.round(v.seed * 20);
    const c = f.on ? ph(f, 1.2) : 0, clamp = Math.sin(Math.PI * seg(c, 0.2, 0.7));
    const vac = io(k); // how much air is out
    r.f.forEach((e, i) => {
      const inside = out ? 1 - eo(seg(f.d, 0.2, 0.8)) : 1;
      tf(e, xy(lerp((1 - i) * 30 - (1 - i) * 30 * vac, (i - 1) * 70, 1 - inside) * 1, lerp(0, -10, 1 - inside) + vac * 10, 0, lerp(1, 0.86, vac)));
    });
    tf(r.pu[0], `scale(${lerp(1, 0.9, vac).toFixed(3)},${lerp(1, 0.82, vac).toFixed(3)})`);
    op(r.pu[0], out ? 1 - eo(seg(f.d, 0, 0.4)) * 0.6 : 1);
    tf(r.bar[0], xy(0, 30 + clamp * 12 * (f.on ? 1 : 0) - eo(seg(f.d, 0.5, 1)) * 10));
    op(r.sl[0], out ? 1 - seg(f.d, 0, 0.3) : seg(f.d, 0.2, 0.5));
    tf(r.sl[0], xy(0, vac * 17));
    tx(r.ct[0], out ? `1 → ${Math.round(lerp(1, n, f.p))}` : `${n} → 1`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], out ? `${n} ×` : `ZIP · ${Math.round(40 + v.seed * 40)}%`);
    pop(r.tag[0], f.d, 0.6);
  },
};
export default def;
