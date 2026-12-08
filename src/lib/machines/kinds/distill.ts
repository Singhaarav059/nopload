// AI assist (summarise, translate, chat): a hopper takes the pages in, and a
// short slip of text prints out of the slot below, the way a receipt does.
import { P, SH, doc, eo, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const def: Def = {
  cyc: 1.6,
  css: `.mx-distill .hp{clip-path:polygon(0 0,100% 0,72% 100%,28% 100%);border-radius:4px}
.mx-distill .sl{border-radius:2px;background:#0E0F11;box-shadow:inset 0 1px 1px #000,0 1px 0 var(--hi)}
.mx-distill .rc{overflow:hidden}
.mx-distill .rp{background:var(--pp);box-shadow:0 0 0 .5px var(--lo),0 2px 3px -1px var(--cs);border-radius:0 0 1px 1px;-webkit-mask:linear-gradient(#000 calc(100% - 3px),transparent 0),conic-gradient(from 135deg at 50% 100%,#000 90deg,transparent 0) 0 100%/6px 3px repeat-x}
.mx-distill .rp b{left:10px;height:2px;border-radius:1px;background:var(--ln)}`,
  html: (v) => {
    let s = SH(70, 188, 180, 14);
    for (let i = 0; i < 3; i++) s += doc(v, 50, 64, 135, -70, "pg");
    s += P("al hp", 96, 18, 128, 46) + P("al", 88, 62, 144, 66, "", "border-radius:10px", P("lcd", 36, 12, 72, 16, "ct", "font-size:8px") + P("led", 18, 17.5, 5, 5, "led") + P("sl", 30, 50, 84, 4));
    let lines = "";
    for (let i = 0; i < 7; i++) lines += `<b style="top:${10 + i * 9}px;width:${34 + ((i * 23 + v.seed * 40) % 30)}px"></b>`;
    s += P("rc", 124, 116, 72, 92, "", "", P("rp", 0, -84, 72, 84, "rp", "", lines));
    return s + P("tag", 210, 150, 76, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const c = f.on ? ph(f, 1.6) : 1;
    r.pg.forEach((e, i) => {
      const k = seg((c + i / 3) % 1, 0, 0.7);
      tf(e, `${xy(((i * 31) % 11) - 5, lerp(0, 120, io(k)), ((i * 17) % 7) - 3)} scale(${lerp(1, 0.6, k).toFixed(3)})`);
      op(e, f.on ? 1 - seg(k, 0.75, 1) : 0);
    });
    const out = Math.max(f.p, f.d > 0 ? 1 : 0) * 78;
    tf(r.rp[0], xy(0, out + eo(seg(f.d, 0.5, 0.8)) * 4));
    const w0 = 800 + Math.round(v.seed * 3000), w1 = Math.round(w0 * 0.14);
    tx(r.ct[0], `${Math.round(lerp(w0, w1, f.p))} W`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${w0} → ${w1} W`);
    pop(r.tag[0], f.d, 0.6);
  },
};
export default def;
