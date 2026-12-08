// Convert: a split-flap board. While the file waits on the shelf the flaps
// clatter through the alphabet, then settle on the new format.
import { P, SH, doc, eo, on, pop, seg, tf, tx, xy, type Def } from "../core";

const N = 5, CW = 34, ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/";
const cell = (i: number) =>
  `<i class="cf" style="left:${35 + i * (CW + 4)}px;top:10px;width:${CW}px;height:50px">` +
  `<i class="hf t" data-r="a"><b></b></i><i class="hf b" data-r="b"><b></b></i>` +
  `<i class="hf t lf" data-r="c"><b></b></i><i class="hf b lf" data-r="d"><b></b></i></i>`;
const def: Def = {
  cyc: 1,
  css: `.mx-convert .cf{border-radius:3px;background:#1B1D21;box-shadow:inset 0 0 0 1px rgba(0,0,0,.6),0 1px 0 rgba(255,255,255,.08)}
.mx-convert .hf{left:0;width:100%;height:50%;overflow:hidden;background:linear-gradient(#2D3035,#26292D);color:var(--lt);font:600 30px/50px var(--font-geist-mono),ui-monospace,monospace;text-align:center;backface-visibility:hidden}
.mx-convert .hf b{left:0;width:100%;height:50px;display:block;position:absolute;top:0}
.mx-convert .t{top:0;border-radius:3px 3px 0 0;transform-origin:50% 100%;box-shadow:inset 0 1px 0 rgba(255,255,255,.08)}
.mx-convert .b{top:50%;border-radius:0 0 3px 3px;transform-origin:50% 0;background:linear-gradient(#232629,#1F2225);border-top:1px solid #0A0B0C}
.mx-convert .b b{top:-25px}`,
  html: (v) => {
    let s = SH(30, 186, 260, 14) + P("rb", 32, 12, 256, 70, "", "border-radius:10px", Array.from({ length: N }, (_, i) => cell(i)).join(""));
    s += P("rod", 74, 80, 6, 62) + P("rod", 240, 80, 6, 62) + P("al", 48, 140, 224, 14, "", "border-radius:4px");
    s += doc(v, 46, 56, 137, 84, "dc") + P("al", 40, 168, 240, 22, "", "border-radius:5px", P("lcd", 82, 4, 76, 14, "ct", "font-size:7.5px") + P("led", 14, 8.5, 5, 5, "led"));
    return s + P("tag", 206, 110, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const pad = (s: string) => (" ".repeat(Math.max(0, (N - s.length) >> 1)) + s).padEnd(N, " ").slice(0, N), from = pad(v.from), to = pad(v.to);
    for (let i = 0; i < N; i++) {
      // working: each flap turns every ~0.16 s; done: the last flips land on the new code, left to right
      let now: string, prev: string, k: number;
      if (f.d > 0 || !f.on) {
        const land = seg(f.d, i * 0.08, i * 0.08 + 0.3);
        now = f.d > 0 ? to[i] : from[i]; prev = f.d > 0 ? ABC[(i * 7 + 3) % ABC.length] : from[i]; k = f.d > 0 ? land : 1;
      } else {
        const step = f.t * 4.5 + i * 0.37, n = Math.floor(step);
        now = ABC[(n * 7 + i * 5) % ABC.length]; prev = ABC[((n - 1) * 7 + i * 5) % ABC.length]; k = step - n;
      }
      const top = k < 0.5, a = top ? eo(k * 2) * -90 : 90 - eo((k - 0.5) * 2) * 90;
      tx(r.a[i].firstElementChild as HTMLElement, now);
      tx(r.b[i].firstElementChild as HTMLElement, prev);
      tx(r.c[i].firstElementChild as HTMLElement, prev);
      tx(r.d[i].firstElementChild as HTMLElement, now);
      tf(r.c[i], `perspective(160px) rotateX(${top ? a.toFixed(1) : -90}deg)`);
      tf(r.d[i], `perspective(160px) rotateX(${top ? 90 : a.toFixed(1)}deg)`);
      if (k >= 1) tx(r.b[i].firstElementChild as HTMLElement, now);
    }
    tf(r.dc[0], xy(0, (1 - eo(f.k)) * 12));
    tx(r.ct[0], `${v.from} → ${v.to}`);
    tx(r.tag[0], `${v.to} ✓`);

    pop(r.tag[0], f.d, 0.6);
    on(r.led[0], "on", f.on);
  },
};
export default def;
