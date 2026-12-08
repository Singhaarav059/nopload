// Merge: a jogger. The documents drop one by one onto the ledge, the ledge jogs
// them square, and a binder clip snaps over the top when the job is done.
import { P, SH, doc, eo, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const def: Def = {
  cyc: 0.9,
  css: `.mx-merge .cl{border-radius:3px 3px 5px 5px}
.mx-merge .wi{width:2px;border-radius:1px}`,
  html: (v) => {
    let s = SH(60, 186, 200, 16) + P("al", 64, 168, 192, 22, "jg", "border-radius:5px", P("lcd", 132, 5, 48, 13, "ct", "font-size:8px") + P("led", 18, 9, 5, 5, "led") + P("lb", 28, 8, 40, 8, "", "", "JOG"));
    s += P("st", 72, 164, 176, 6, "lip", "border-radius:2px");
    for (let i = 0; i < v.n; i++) s += doc(v, 72, 94, 124, 70, "d");
    s += P("rod wi", 150, 46, 2, 22, "w1", "transform-origin:bottom") + P("rod wi", 168, 46, 2, 22, "w2", "transform-origin:bottom");
    s += P("rb cl", 138, 64, 44, 14, "cl");
    return s + P("tag", 196, 128, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const n = v.n, dropped = f.p * n, jog = f.on ? Math.sin(ph(f, 0.9) * Math.PI * 2) * 0.8 : 0;
    const sq = eo(seg(f.d, 0, 0.35)); // squared up at the end
    r.d.forEach((e, i) => {
      const k = eo(seg(dropped - i, 0, 0.9)), skew = 1 - Math.max(sq, seg(dropped - i - 1.4, 0, 1) * 0.7);
      const x = (((i * 41) % 9) - 4) * 1.6 * skew + jog, rot = (((i * 29) % 7) - 3) * 0.9 * skew;
      tf(e, xy(x, lerp(-190, -(n - 1 - i) * 1.5, k), rot));
    });
    tf(r.jg[0], xy(jog * 0.6, 0));
    tf(r.lip[0], xy(jog, 0));
    // the clip: waits above, comes down and snaps (a 4% overshoot, then holds)
    const c = seg(f.d, 0.2, 0.62), y = lerp(-70, 0, io(c)), s = c < 1 ? 1 : 1 + 0.04 * Math.sin(seg(f.d, 0.62, 0.82) * Math.PI);
    tf(r.cl[0], xy(0, y - (n - 1) * 1.5, 0, s));
    [r.cl[0], r.w1[0], r.w2[0]].forEach((e) => op(e, f.d > 0.2 ? 1 : 0));
    const open = 1 - seg(f.d, 0.55, 0.65);
    tf(r.w1[0], xy(0, y - (n - 1) * 1.5, -28 * open - 8));
    tf(r.w2[0], xy(0, y - (n - 1) * 1.5, 28 * open + 8));
    tx(r.ct[0], `${Math.min(n, Math.floor(dropped + 0.1))}/${n}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${n} → 1 ${v.to}`);
    pop(r.tag[0], f.d, 0.6);
  },
};
export default def;
