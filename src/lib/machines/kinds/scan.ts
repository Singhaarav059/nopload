// Read (OCR, scan a code, caption): a flatbed scanner. The light bar sweeps the
// glass under the document and each line it reads is typed onto the card beside it.
import { P, SH, doc, io, lerp, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const def: Def = {
  cyc: 2,
  css: `.mx-scan .gl{border-radius:3px;background:linear-gradient(160deg,#30343B,#23262B 60%,#2B2E34);box-shadow:inset 0 1px 3px rgba(0,0,0,.6),0 1px 0 var(--hi)}
.mx-scan .sb{border-radius:2px}
.mx-scan .sb:after{content:"";position:absolute;left:4px;right:4px;top:3px;height:2px;border-radius:1px;background:#FFF6E2}
.mx-scan .rd{height:2px;border-radius:1px;background:var(--ink);opacity:.62;transform-origin:0 50%}`,
  html: (v) => {
    let s = SH(18, 186, 186, 14) + SH(206, 178, 100, 12) + P("al", 22, 36, 182, 152, "", "border-radius:8px") + P("gl", 32, 46, 162, 118);
    s += doc(v, 92, 104, 66, 52, "dc");
    s += P("al sb", 30, 0, 166, 9, "lb");
    s += `<i class="dc" style="left:212px;top:30px;width:92px;height:148px"></i>`;
    for (let i = 0; i < 9; i++) s += P("rd", 222, 46 + i * 13, 52 + ((i * 29 + v.seed * 40) % 22), 2, "rd");
    return s + P("lcd", 132, 168, 62, 14, "ct", "font-size:7.5px") + P("led", 36, 172.5, 5, 5, "led") + P("tag", 222, 186, 74, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const c = f.on ? ph(f, 2) : 0, y = lerp(48, 156, io(seg(c, 0.05, 0.9)));
    tf(r.lb[0], xy(0, f.on ? y : 48 + 108 * (1 - io(seg(f.d, 0, 0.6)))));
    const lines = r.rd.length, read = f.d > 0 ? lines : f.p * lines;
    r.rd.forEach((e, i) => tf(e, `scaleX(${seg(read - i, 0, 1).toFixed(3)})`));
    const conf = Math.round(lerp(88, 98, f.p));
    tx(r.ct[0], `${Math.floor(read)} · ${conf}%`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${lines} · ${v.to === v.from ? "TXT" : v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
