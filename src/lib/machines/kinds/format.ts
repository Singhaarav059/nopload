// Format / tidy (JSON, SQL, case, line tools): a composing stick. The jumbled
// lines of type are combed into place, one line per stroke, with their indents.
import { P, SH, cl, eo, io, lerp, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const L = 8, IND = [0, 1, 2, 2, 1, 2, 1, 0];
const def: Def = {
  cyc: 0.9,
  css: `.mx-format .sg{height:5px;border-radius:1.5px;background:var(--n2);opacity:.78}
.mx-format .sg.k{background:var(--mk);opacity:.9}
.mx-format .cb{border-radius:3px}
.mx-format .cb:after{content:"";position:absolute;left:4px;right:4px;bottom:-5px;height:5px;background:repeating-linear-gradient(90deg,var(--c3) 0 2px,transparent 2px 5px)}`,
  html: (v) => {
    let s = SH(56, 188, 208, 14) + P("al", 58, 16, 204, 174, "", "border-radius:8px") + P("dc", 74, 28, 172, 146);
    for (let i = 0; i < L; i++) {
      const a = 18 + ((i * 29 + v.seed * 60) % 36), b = 12 + ((i * 17) % 30);
      s += `<i data-r="ln" style="left:90px;top:${42 + i * 15}px;width:140px;height:5px;--mk:${v.mark}">${P("sg k", 0, 0, a, 5)}${P("sg", a + 5, 0, b, 5)}</i>`;
    }
    s += P("al cb", 66, 0, 188, 8, "cb");
    return s + P("lcd", 196, 172, 56, 12, "ct", "font-size:7px;height:12px") + P("led", 70, 175.5, 5, 5, "led") + P("tag", 30, 196, 74, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const set = f.d > 0 ? L : f.p * L, c = f.on ? ph(f, 0.9) : 1;
    r.ln.forEach((e, i) => {
      const k = io(cl(set - i)), jx = (((i * 37 + v.seed * 91) % 1) * 2 - 1) * 16, jr = ((i * 53) % 7) - 3;
      tf(e, xy(lerp(jx + 8, IND[i] * 12, k), 0, lerp(jr * 1.4, 0, k)));
    });
    const line = Math.min(L - 1, Math.floor(set)), y = 34 + line * 15 + io(seg(c, 0.1, 0.8)) * 12 - eo(seg(f.d, 0, 0.5)) * 30;
    tf(r.cb[0], xy(0, y));
    tx(r.ct[0], `${Math.floor(set)}/${L}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${L * 6} LN · ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
