// Verify / validate: a dial gauge on a stand. A feeler arm runs over the
// document, the needle wanders as it reads, and settles in the pass band.
import { P, SH, doc, eo, io, lerp, ph, pop, seg, tf, tx, xy, type Def } from "../core";

const CX = 214, CY = 82, R = 52;
const def: Def = {
  cyc: 1.9,
  css: `.mx-verify .fc{border-radius:50%;background:var(--pp);box-shadow:inset 0 0 0 1px var(--lo),inset 0 3px 6px -3px var(--sh)}
.mx-verify .bd{border-radius:50%;background:conic-gradient(transparent 0 6deg,var(--ac) 6deg 34deg,transparent 34deg);-webkit-mask:radial-gradient(closest-side,transparent 82%,#000 83% 92%,transparent 93%);mask:radial-gradient(closest-side,transparent 82%,#000 83% 92%,transparent 93%)}
.mx-verify .tk{left:${CX - 0.5}px;top:${CY - R + 8}px;width:1px;height:6px;background:var(--ink);opacity:.55;transform-origin:50% ${R - 8}px}
.mx-verify .nd{left:${CX - 1.5}px;top:${CY - R + 12}px;width:3px;height:${R - 12}px;border-radius:2px;background:var(--n2);transform-origin:50% 100%}
.mx-verify .ar{height:4px;border-radius:2px;transform-origin:100% 50%}`,
  html: (v) => {
    let s = SH(20, 186, 290, 14) + P("al", 22, 168, 286, 20, "", "border-radius:5px") + doc(v, 92, 70, 42, 98, "dc");
    s += P("rod", CX - 4, CY + 40, 8, 90) + P("al", CX - R - 8, CY - R - 8, 2 * R + 16, 2 * R + 16, "", "border-radius:50%");
    s += P("fc", CX - R, CY - R, 2 * R, 2 * R) + P("bd", CX - R, CY - R, 2 * R, 2 * R);
    for (let i = 0; i <= 10; i++) s += `<i class="tk" style="transform:rotate(${-120 + i * 24}deg);height:${i % 5 ? 5 : 8}px"></i>`;
    s += P("nd", CX - 1.5, CY - R + 12, 3, R - 12, "nd") + P("nv", CX - 6, CY - 6, 12, 12, "", "border-radius:50%");
    s += P("rod ar", 92, 128, 120, 4, "ar") + P("st", 84, 124, 12, 12, "tip", "border-radius:50%");
    return s + P("lcd", 186, 150, 56, 14, "ct", "font-size:7.5px") + P("tag", 40, 66, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const c = ph(f, 1.9), run = f.on ? io(seg(c, 0, 0.9)) : 0.5;
    const bump = f.on ? Math.sin(f.t * 23) * 1.2 + Math.sin(f.t * 9.3) * 1.6 : 0;
    const x = lerp(60, 110, run);
    tf(r.tip[0], xy(x - 84, bump));
    const L = 212 - x, a = (Math.atan2(-bump, L) * 180) / Math.PI;
    tf(r.ar[0], `rotate(${a.toFixed(2)}deg) scaleX(${(L / 120).toFixed(3)})`);
    const settle = io(seg(f.d, 0, 0.7));
    const wander = -80 + f.p * 60 + Math.sin(f.t * 3.1) * 14 + Math.sin(f.t * 7.7) * 6;
    tf(r.nd[0], `rotate(${lerp(f.on ? wander : -100, 20, settle).toFixed(1)}deg)`);
    const n = Math.round(f.p * (40 + v.seed * 200));
    tx(r.ct[0], f.d > 0.5 ? "✓ 0" : `${n}`);
    tx(r.tag[0], `✓ ${v.from}`);
    pop(r.tag[0], f.d, 0.5);
    tf(r.dc[0], xy((1 - eo(f.k)) * -120, 0));
  },
};
export default def;
