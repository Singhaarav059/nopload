// Encode / decode: a cipher wheel. The plain tape runs in over the top, the
// inner disc steps one place per character, and the re-cut text runs out.
import { P, SH, eo, io, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const G = "ABCDEFGHJKLMNPRSTUVWXYZ0".split(""), R = 66, CX = 160, CY = 124;
const OUT: [RegExp, string][] = [[/base64|b64/, "QWxsS2l0IGZpbGVz"], [/base32/, "IFWGYS3JOQ"], [/binary/, "01000001 01101100"], [/hex/, "41 6C 6C 4B 69 74"], [/morse/, ".- .-.. .-.. -.-"], [/url/, "all%20kit%3F"], [/rot13/, "NyyXvg svyrf"], [/roman/, "MMXXVI"], [/html/, "&lt;b&gt;AllKit"], [/nato/, "ALFA LIMA LIMA"]];
const ring = (r: number, cls: string, off: number) =>
  G.map((g, i) => `<i class="${cls}" style="transform:rotate(${(i * 360) / G.length + off}deg) translateY(-${r}px)">${g}</i>`).join("");
const def: Def = {
  cyc: 0.8,
  css: `.mx-cipher .gl{left:${CX - 5}px;top:${CY - 5}px;width:10px;height:10px;text-align:center;line-height:10px;font-size:8px;color:var(--ink)}
.mx-cipher .gi{left:-5px;top:-5px;width:10px;height:10px;text-align:center;line-height:10px;font-size:7.5px;color:var(--lt)}
.mx-cipher .rg{border-radius:50%}
.mx-cipher .tp{background:var(--pp);box-shadow:0 0 0 .5px var(--lo),0 1px 2px var(--lo);overflow:hidden}
.mx-cipher .tp b{top:4px;white-space:nowrap;font-size:8.5px;letter-spacing:.12em;color:var(--ink)}`,
  html: (v) => {
    const out = (OUT.find(([re]) => re.test(v.slug))?.[1] ?? "QWxsS2l0") + "  ";
    let s = SH(70, 190, 180, 14) + P("al rg", CX - R - 16, CY - R - 16, 2 * R + 32, 2 * R + 32) + ring(R + 6, "gl", 0);
    s += P("nv rg", CX - R + 8, CY - R + 8, 2 * R - 16, 2 * R - 16, "dk", "", `<i style="left:${R - 8}px;top:${R - 8}px">${ring(R - 20, "gi", 7.5)}</i>`);
    s += P("al rg", CX - 12, CY - 12, 24, 24) + P("sc", CX - 2, CY - 2, 4, 4);
    s += P("tp", 14, 22, 132, 16, "", "", `<b data-r="a">${"AllKit · 2026 · ".repeat(4)}</b>`) + P("tp", 174, 22, 132, 16, "", "", `<b data-r="b">${out.repeat(4)}</b>`);
    s += P("rb", 142, 16, 36, 28, "", "border-radius:5px", P("led", 15.5, 4, 5, 5, "led"));
    return s + P("lcd", 236, 186, 56, 14, "ct", "font-size:7.5px") + P("tag", 28, 186, 82, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const c = ph(f, 0.8), steps = Math.floor(f.t / 0.8), m = f.on ? io(seg(c, 0.1, 0.5)) : 0;
    const run = (steps + m) * 7.2;
    for (const e of [r.a[0], r.b[0]]) {
      if (!+e.dataset.w!) e.dataset.w = String(e.scrollWidth / 4); // one repeat's width, measured once laid out
      const w = +e.dataset.w! || 100;
      tf(e, xy((run % w) - w + 8, 0));
    }
    tf(r.dk[0], `rotate(${(-(steps + m) * (360 / G.length)).toFixed(2)}deg) scale(${(0.96 + 0.04 * eo(f.k)).toFixed(3)})`);
    const chars = Math.round(f.p * (80 + v.seed * 400));
    tx(r.ct[0], `${chars}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${v.from} → ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
