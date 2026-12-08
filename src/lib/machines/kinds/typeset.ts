// PDF to an office file: a typesetter's case. The page is taken apart block by
// block (heading, paragraphs, table) and each block slides into its drawer.
import { P, SH, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

// the page's blocks: x, y, w, h, drawer (0 heading, 1 text, 2 table)
const B: [number, number, number, number, number][] = [[42, 54, 50, 8, 0], [42, 70, 64, 22, 1], [42, 98, 64, 30, 2], [42, 134, 64, 18, 1]];
const DY = [52, 96, 140];
const def: Def = {
  cyc: 1.6,
  css: `.mx-typeset .bk{border-radius:1px;background:repeating-linear-gradient(var(--ln) 0 1.5px,transparent 1.5px 5px)}
.mx-typeset .k0{background:var(--mk)}
.mx-typeset .k2{background:linear-gradient(90deg,var(--ln) 1px,transparent 1px) 0 0/25% 100%,linear-gradient(var(--ln) 1px,transparent 1px) 0 0/100% 33.3%;box-shadow:inset -1px -1px 0 var(--ln)}
.mx-typeset .dr{border-radius:3px}
.mx-typeset .pu{border-radius:2px}`,
  html: (v) => {
    let s = SH(22, 188, 280, 14) + `<i class="dc" style="left:30px;top:42px;width:88px;height:120px"></i>`;
    for (const [x, y, w, h, k] of B) s += P(`bk k${k}`, x, y, w, h, "bk", `--mk:${v.mark}`);
    s += P("bk k0", 0, 0, 50, 8, "fly", `--mk:${v.mark}`);
    s += P("al", 186, 36, 108, 152, "", "border-radius:6px");
    for (let i = 0; i < 3; i++) s += P("st dr", 194, DY[i], 92, 38, "dr", "", P("rb pu", 54, 17, 22, 4) + P("lcd", 6, 4, 26, 10, "", "font-size:6.5px", ["H1", "¶", "TBL"][i]));
    return s + P("lcd", 30, 170, 88, 14, "ct", "font-size:7.5px") + P("led", 270, 42, 5, 5, "led") + P("tag", 120, 196, 80, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const taken = Math.floor(f.p * B.length + 0.001), i = Math.min(B.length - 1, taken), [x, y, w, h, k] = B[i];
    const c = f.on ? ph(f, 1.6) : 0, m = io(seg(c, 0.1, 0.7)), into = seg(c, 0.7, 0.95);
    r.bk.forEach((e, j) => op(e, j < taken ? 0.18 : 1));
    const fly = r.fly[0];
    if (fly.dataset.i !== String(i)) {
      fly.dataset.i = String(i);
      fly.className = `bk k${k}`;
      fly.style.width = w + "px";
      fly.style.height = h + "px";
    }
    tf(fly, `${xy(lerp(x, 226, m), lerp(y, DY[k] + 16 - h / 2, m))} scale(${lerp(1, 0.6, m).toFixed(3)})`);
    op(fly, f.on && c > 0.05 ? 1 - into : 0);
    r.dr.forEach((e, j) => tf(e, xy(j === k && f.on ? -6 * Math.sin(Math.PI * seg(c, 0.55, 1)) : 0, 0)));
    tx(r.ct[0], `${v.from} → ${v.to}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${B.length * 3} → ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
