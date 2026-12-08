// Redact / scrub: an ink roller runs down the page and the marked lines go
// solid black behind it; the rest of the text is left as it was.
import { P, SH, cl, doc, eo, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const X = 92, Y = 26, W = 136, H = 160, LINES = 8, MARKED = [1, 3, 4, 6];
const def: Def = {
  cyc: 1.8,
  css: `.mx-redact .bar{height:7px;border-radius:1px;background:#16181B;transform-origin:0 50%}
.mx-redact .rl{border-radius:7px;background:linear-gradient(#45484E,#2A2C30 45%,#17191B);box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 3px 5px -1px var(--sh)}
.mx-redact .yk{border:3px solid var(--c3);border-bottom:0;border-radius:6px 6px 0 0}
.mx-redact .ln2{height:2px;border-radius:1px;background:var(--ln)}`,
  html: (v) => {
    let s = SH(84, 186, 152, 14) + doc(v, W, H, X, Y, "", "dc-text").replace(/<span class="tl">.*?<\/span>/, "");
    for (let i = 0; i < LINES; i++) {
      const y = Y + 22 + i * 16, w = 70 + ((i * 37 + v.seed * 50) % 40);
      s += P("ln2", X + 14, y + 2, w, 2) + (MARKED.includes(i) ? P("bar", X + 12, y - 1, w + 4, 8, "bar") : "");
    }
    s += P("", 0, 0, 0, 0, "ro", "", P("rod", 154, -50, 6, 50) + P("yk", 70, -10, 180, 18) + P("rl", 74, -8, 172, 16) + P("rb", 148, -76, 18, 30, "", "border-radius:6px"));
    return s + P("lcd", 246, 178, 50, 14, "ct", "font-size:7.5px") + P("led", 250, 30, 5, 5, "led") + P("tag", 30, 178, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const c = f.on ? ph(f, 1.8) : 0, y = lerp(Y + 6, Y + H - 4, io(seg(c, 0.05, 0.85)));
    const park = eo(seg(f.d, 0, 0.6)), ry = lerp(f.on ? y : Y - 30, Y - 30, park);
    tf(r.ro[0], xy(0, ry));
    op(r.ro[0], 1 - seg(f.d, 0.5, 0.9));
    const due = Math.min(MARKED.length, f.d > 0 ? MARKED.length : Math.round(f.p * MARKED.length + 0.5));
    r.bar.forEach((e, i) => {
      const lineY = Y + 22 + MARKED[i] * 16, inked = i < due - 1 || (i === due - 1 && (!f.on || ry > lineY));
      tf(e, `scaleX(${inked ? 1 : f.on && i === due - 1 ? cl((ry - lineY + 6) / 10) : 0})`);
    });
    tx(r.ct[0], `${due}/${MARKED.length}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `■ ${MARKED.length} · ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
