// Compose / edit: a drafting board. The parallel rule slides to the next line,
// the pen runs along it and adds the new layer to the document.
import { P, SH, doc, io, lerp, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const X = 96, Y = 30, W = 128, H = 150, LAYERS = 5;
const def: Def = {
  cyc: 1.8,
  css: `.mx-compose .ly{height:5px;border-radius:2px;background:var(--mk);opacity:.85;transform-origin:0 50%}
.mx-compose .ru{border-radius:2px;background:linear-gradient(var(--a1),var(--a2));box-shadow:inset 0 1px 0 var(--hi),0 2px 3px var(--lo)}
.mx-compose .ru:before{content:"";position:absolute;left:4px;right:4px;bottom:1px;height:3px;background:repeating-linear-gradient(90deg,var(--mut) 0 1px,transparent 1px 6px);opacity:.5}
.mx-compose .pn{width:8px;height:44px;margin-left:-4px;border-radius:4px 4px 1px 1px;transform-origin:50% 100%;background:linear-gradient(90deg,var(--n2),var(--n1) 45%,var(--n2))}
.mx-compose .pn:after{content:"";position:absolute;left:2px;bottom:-4px;width:4px;height:5px;clip-path:polygon(0 0,100% 0,50% 100%);background:#16181B}
.mx-compose .cb{width:1px;background:var(--mut);opacity:.6}`,
  html: (v) => {
    let s = SH(30, 188, 260, 14) + P("al", 34, 14, 252, 178, "", "border-radius:8px") + P("bed", 44, 22, 232, 162, "", "border-radius:4px");
    s += doc(v, W, H, X, Y, "", "");
    for (let i = 0; i < LAYERS; i++) s += P("ly", X + 18, Y + 30 + i * 24, 60 + ((i * 31 + v.seed * 40) % 30), 5, "ly", `--mk:${v.mark}`);
    s += P("cb", 50, 22, 1, 162) + P("cb", 269, 22, 1, 162);
    s += P("ru", 44, 0, 232, 12, "ru") + P("pn", 0, 0, 8, 44, "pn");
    return s + P("lcd", 220, 168, 50, 12, "ct", "font-size:7px;height:12px") + P("led", 52, 172, 5, 5, "led") + P("tag", 30, 196, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const done = Math.min(LAYERS, Math.floor(f.p * LAYERS + 0.001)), i = Math.min(LAYERS - 1, done);
    const c = f.on ? ph(f, 1.8) : 1, ly = Y + 30 + i * 24, w = 60 + ((i * 31 + v.seed * 40) % 30);
    const move = io(seg(c, 0, 0.25)), draw = io(seg(c, 0.3, 0.85));
    const prev = Y + 30 + Math.max(0, i - 1) * 24;
    const ry = f.on ? lerp(prev, ly, move) - 18 : ly - 18;
    tf(r.ru[0], xy(0, ry));
    const px = X + 18 + w * (f.on ? draw : 1);
    tf(r.pn[0], `${xy(px, ry - 40 + (f.on && c > 0.28 && c < 0.87 ? 2 : -4))} rotate(18deg)`);
    r.ly.forEach((e, j) => tf(e, `scaleX(${j < done || f.d > 0 ? 1 : j === i && f.on ? draw.toFixed(3) : 0})`));
    tx(r.ct[0], `L ${Math.min(LAYERS, done + 1)}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `+${LAYERS} · ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
