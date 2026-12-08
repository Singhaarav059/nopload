// Resize: a pantograph. One arm turns on a pivot; its stylus traces the small
// document's outline while the pen further along draws it at the new size.
import { P, clip, SH, doc, eo, lerp, op, ph, pop, tf, tx, on, xy, type Def } from "../core";

const PX = 40, PY = 176, K = 3.2;
const SX = 56, SY = 130, SW = 32, SHH = 42;
// a point on the small rectangle's outline, u in 0..1 going round it
function round(u: number): [number, number] {
  const per = 2 * (SW + SHH), d = (u % 1) * per;
  if (d < SW) return [SX + d, SY];
  if (d < SW + SHH) return [SX + SW, SY + d - SW];
  if (d < 2 * SW + SHH) return [SX + SW - (d - SW - SHH), SY + SHH];
  return [SX, SY + SHH - (d - 2 * SW - SHH)];
}
const def: Def = {
  cyc: 2.4,
  css: `.mx-resize .ar{height:5px;border-radius:3px;transform-origin:0 50%}
.mx-resize .hd{width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:3px}
.mx-resize .nb{width:3px;height:3px;margin:-1.5px 0 0 -1.5px;border-radius:50%;background:var(--ac)}`,
  html: (v) => {
    const big = doc(v, SW * K, SHH * K, PX + (SX - PX) * K, PY + (SY - PY) * K, "bg", "");
    let s = SH(18, 188, 284, 14) + P("al", 20, 20, 280, 172, "", "border-radius:8px") + P("bed", 28, 28, 264, 156, "", "border-radius:4px");
    s += doc(v, SW, SHH, SX, SY) + big;
    s += P("rod ar", PX, PY - 2.5, 10, 5, "ar");
    s += P("al hd", 0, 0, 10, 10, "st") + P("nv hd", 0, 0, 10, 10, "pn", "", P("nb", 5, 5, 3, 3));
    s += P("rb", PX - 8, PY - 8, 16, 16, "", "border-radius:50%");
    return s + P("lcd", 206, 164, 74, 14, "ct", "font-size:7.5px") + P("led", 36, 34, 5, 5, "led") + P("tag", 210, 140, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const [x, y] = f.on || f.d < 1 ? round(ph(f, 2.4)) : [SX, SY];
    const px = PX + (x - PX) * K, py = PY + (y - PY) * K;
    const L = Math.hypot(px - PX, py - PY), a = (Math.atan2(py - PY, px - PX) * 180) / Math.PI;
    tf(r.ar[0], `rotate(${a.toFixed(2)}deg) scaleX(${(L + 6) / 10})`);
    tf(r.st[0], xy(x, y));
    tf(r.pn[0], xy(px, py));
    const shown = Math.max(f.p, eo(f.d));
    clip(r.bg[0], `inset(0 0 ${((1 - shown) * 100).toFixed(1)}% 0)`);
    op(r.bg[0], 0.3 + 0.7 * shown);
    const w0 = 800 + Math.round(v.seed * 4) * 100, h0 = Math.round((w0 * 3) / 4), w = Math.round(lerp(w0, w0 * 2, f.p)), h = Math.round((w * 3) / 4);
    tx(r.ct[0], `${w}×${h}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${w0 * 2}×${h0 * 2}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
