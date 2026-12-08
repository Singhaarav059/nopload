// Crop / trim: four rubber corner guides close in on the document to the new
// frame; the margins outside go dark, then fall away and the frame is kept.
import { P, clip, SH, doc, eo, io, lerp, op, pop, seg, tf, tx, xy, type Def } from "../core";

const X = 72, Y = 34, W = 176, H = 132;
const def: Def = {
  cyc: 2,
  css: `.mx-crop .g{width:24px;height:24px;border:0 solid var(--r1);border-width:5px 0 0 5px;border-radius:3px 0 0 0;filter:drop-shadow(0 1px 1px var(--lo))}
.mx-crop .dm{background:rgba(16,20,28,.34)}`,
  html: (v) => {
    let s = SH(36, 186, 248, 16) + P("al", 40, 18, 240, 174, "", "border-radius:8px") + P("bed", 50, 26, 220, 154, "", "border-radius:4px");
    s += doc(v, W, H, X, Y, "dc");
    for (let i = 0; i < 4; i++) s += P("dm", 0, 0, 1, 1, "dm", "transform-origin:0 0");
    for (let i = 0; i < 4; i++) s += P("g", 0, 0, 24, 24, "g", `transform-origin:0 0`);
    return s + P("lcd", 206, 166, 60, 12, "ct", "font-size:7px;height:12px") + P("tag", 128, 196, 64, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const mx = 18 + v.seed * 20, my = 12 + v.seed * 14;
    const c = io(Math.min(1, f.p * 1.15)) * eo(f.k), breathe = f.on ? Math.sin(f.t * 2.4) * 1.5 : 0;
    const l = X - 8 + (mx + 8) * c + breathe, t = Y - 8 + (my + 8) * c + breathe, rr = X + W + 8 - (mx + 8) * c - breathe, b = Y + H + 8 - (my + 8) * c - breathe;
    const rot = [0, 90, 270, 180], at = [[l, t], [rr, t], [l, b], [rr, b]];
    const gone = eo(seg(f.d, 0.1, 0.6));
    r.g.forEach((e, i) => { tf(e, xy(at[i][0], at[i][1], rot[i])); op(e, 1 - gone); });
    // the dark margins: top, bottom, left, right of the frame, inside the document
    const T = Y + my, R = X + W - mx, B = Y + H - my;
    const box = [[X, Y, W, my], [X, B, W, my], [X, T, mx, B - T], [R, T, mx, B - T]];
    r.dm.forEach((e, i) => { const [x, y, w, h] = box[i]; tf(e, `translate(${x}px,${y}px) scale(${w},${h})`); op(e, Math.min(1, f.p * 1.4) * (1 - gone)); });
    clip(r.dc[0], gone ? `inset(${(my * gone).toFixed(1)}px ${(mx * gone).toFixed(1)}px)` : "");
    const ow = 4032, oh = 3024, nw = Math.round(ow * (1 - (2 * mx) / W)), nh = Math.round(oh * (1 - (2 * my) / H));
    tx(r.ct[0], `${Math.round(lerp(ow, nw, c))}×${Math.round(lerp(oh, nh, c))}`);
    tx(r.tag[0], `${nw}×${nh}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
