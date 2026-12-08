// Inspect / view / detect: the document stands on a small turntable under a
// watchmaker's loupe; as it reads, the facts come out on paper tags.
import { P, SH, doc, eo, op, pop, seg, tf, tx, on, xy, type Def } from "../core";
import type { Doc } from "../rules";

const FACTS: Record<Doc, [string, string, string]> = {
  photo: ["4032×3024", "sRGB", "EXIF 42"], paper: ["A4", "12 PG", "PDF 1.7"], film: ["1080P", "30 FPS", "H.264"],
  tape: ["44.1 KHZ", "2 CH", "03:21"], sheet: ["480×12", "UTF-8", "CSV"], text: ["UTF-8", "LF", "2.1 KB"],
  code: ["UTF-8", "LF", "2.1 KB"], parcel: ["14 ×", "ZIP", "8.2 MB"], token: ["RSA", "2048", "PEM"],
};
const def: Def = {
  cyc: 3,
  css: `.mx-inspect .tt{border-radius:50%;background:repeating-radial-gradient(circle,var(--a1) 0 1px,var(--a2) 1px 3px);box-shadow:inset 0 0 0 1px var(--lo),0 2px 3px var(--lo)}
.mx-inspect .lp{border-radius:50%;background:radial-gradient(circle at 40% 35%,rgba(255,255,255,.5),rgba(255,255,255,.08) 45%,rgba(20,24,32,.12));box-shadow:inset 0 0 0 5px var(--r1),inset 0 0 0 6px rgba(255,255,255,.15),0 6px 12px -6px var(--sh)}
.mx-inspect .bar{border-radius:3px;transform-origin:0 50%}`,
  html: (v) => {
    let s = SH(40, 188, 170, 14) + P("tt", 42, 158, 160, 30) + P("al", 62, 164, 120, 12, "", "border-radius:50%");
    s += doc(v, 92, 112, 76, 50, "dc");
    s += P("rod", 196, 18, 6, 168) + P("al", 188, 176, 22, 12, "", "border-radius:4px") + P("rod bar", 120, 26, 80, 5, "", "border-radius:3px");
    s += P("lp", 88, 18, 64, 64, "lp") + P("led", 194, 30, 5, 5, "led");
    for (let i = 0; i < 3; i++) s += P("tag", 218, 52 + i * 28, 84, 18, "f", `--mk:${v.mark};opacity:0`);
    return s + P("tag", 222, 150, 76, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const sway = f.on ? Math.sin(f.t * 1.4) : 0;
    tf(r.dc[0], `perspective(500px) rotateY(${(sway * 14).toFixed(1)}deg)`);
    const a = f.t * 2.1, x = f.on ? Math.cos(a) * 18 : 0, y = f.on ? Math.sin(a * 1.3) * 22 + 20 : 10;
    tf(r.lp[0], xy(x, y));
    const facts = FACTS[v.doc];
    r.f.forEach((e, i) => {
      const k = f.d > 0 ? 1 : eo(seg(f.p * 3.2 - i, 0, 1));
      tx(e, facts[i]);
      op(e, k);
      tf(e, xy((1 - k) * -12, 0));
    });
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${v.from} ✓`);
    pop(r.tag[0], f.d);
  },
};
export default def;
