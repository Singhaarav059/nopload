// Render to image: a photo printer. Each page feeds out of the slot as a print,
// the picture comes up as it develops, and the print is laid on the pile.
import { P, SH, doc, eo, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const def: Def = {
  cyc: 2.2,
  css: `.mx-render .pr{background:var(--pp);border-radius:2px;padding:5px 5px 14px;box-shadow:0 0 0 .5px var(--lo),0 2px 4px -1px var(--cs)}
.mx-render .pr>.dc{position:relative;left:0;top:0;width:100%!important;height:100%!important;box-shadow:none}
.mx-render .sl{border-radius:2px;background:#0B0C0E;box-shadow:inset 0 1px 1px #000,0 1px 0 rgba(255,255,255,.12)}`,
  html: (v) => {
    const print = (r: string, x: number, y: number) => P("pr", x, y, 92, 76, r, "", doc(v, 82, 57));
    let s = SH(40, 188, 250, 14);
    for (let i = 0; i < 3; i++) s += print("pile", 196, 136 - i * 2);
    s += P("", 66, 94, 112, 100, "", "overflow:hidden", print("pr", 10, 0));
    s += P("rb", 56, 30, 132, 70, "", "border-radius:12px 12px 8px 8px", P("al", 8, 8, 116, 22, "", "border-radius:5px", P("lcd", 52, 4, 58, 14, "ct", "font-size:7.5px") + P("led", 10, 8.5, 5, 5, "led")) + P("sl", 16, 60, 100, 4));
    return s + P("tag", 196, 108, 92, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const n = Math.max(2, v.n + 1), page = Math.min(n, 1 + Math.floor(f.p * n));
    const c = f.on ? ph(f, 2.2) : 0, out = io(seg(c, 0.05, 0.55)), dev = seg(c, 0.2, 0.75), away = eo(seg(c, 0.78, 1));
    tf(r.pr[0], xy(lerp(0, 130, away), lerp(-80, 0, out) + away * 36, away * 6));
    op(r.pr[0], 1 - seg(c, 0.94, 1));
    op(r.pr[0].firstElementChild as HTMLElement, 0.25 + 0.75 * dev);
    const pile = Math.min(3, page - 1 + (f.d > 0 ? 1 : 0));
    r.pile.forEach((e, i) => { op(e, i < pile ? 1 : 0); tf(e, xy(0, 0, ((i * 47) % 5) - 2)); });
    tx(r.ct[0], `${page}/${n} ${v.to}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${n} × ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
