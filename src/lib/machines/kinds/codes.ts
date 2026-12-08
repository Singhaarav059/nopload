// Make codes (QR, barcodes): a punch press. The card moves under the head and
// the code is punched into it row by row; a barcode is punched bar by bar.
import { P, clip, SH, eo, pop, ph, seg, tf, tx, on, xy, type Def } from "../core";

const N = 21, M = 4; // modules, module size (px)
function grid(seed: number) {
  let s = 0, out = "";
  const bit = (x: number, y: number) => {
    const fin = (a: number, b: number) => x >= a && x < a + 7 && y >= b && y < b + 7;
    if (fin(0, 0) || fin(N - 7, 0) || fin(0, N - 7)) {
      const fx = x < 7 ? x : x - (N - 7), fy = y < 7 ? y : y - (N - 7), r = Math.max(Math.abs(fx - 3), Math.abs(fy - 3));
      return r !== 2;
    }
    s = (Math.imul(s ^ (x * 73856093) ^ (y * 19349663) ^ Math.floor(seed * 1e6), 2654435761) >>> 0);
    return s % 7 < 3;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (bit(x, y)) out += `M${x * M} ${y * M}h${M}v${M}h-${M}z`;
  return out;
}
const bars = (seed: number) => {
  let d = "", x = 0;
  for (let i = 0; x < 80; i++) { const w = 1 + (((i * 7 + seed * 13) | 0) % 3); if (i % 2 === 0) d += `M${x} 0h${w}v44h-${w}z`; x += w + 1; }
  return d;
};
const def: Def = {
  cyc: 0.9,
  css: `.mx-codes .cd{border-radius:3px;background:var(--pp);box-shadow:0 0 0 .5px var(--lo),0 2px 4px -1px var(--cs)}
.mx-codes svg{width:100%;height:100%;display:block}
.mx-codes path{fill:#16181B}
.mx-codes .pu{border-radius:1px;background:linear-gradient(90deg,var(--c3),var(--c2),var(--c3))}`,
  html: (v) => {
    const qr = !/barcode|ean|upc/.test(v.slug), w = qr ? N * M : 80, h = qr ? N * M : 44;
    let s = SH(30, 186, 260, 14) + P("al", 34, 150, 252, 38, "", "border-radius:6px", P("lcd", 182, 12, 62, 14, "ct", "font-size:7.5px") + P("led", 14, 16.5, 5, 5, "led"));
    s += P("bed", 70, 144, 180, 8, "", "border-radius:2px");
    s += P("cd", 160 - w / 2 - 10, 140 - h - 10, w + 20, h + 20, "cd", "", P("", 10, 10, w, h, "rv", "", `<svg viewBox="0 0 ${w} ${h}"><path d="${qr ? grid(v.seed) : bars(v.seed)}"/></svg>`));
    s += P("rod", 56, 18, 8, 134) + P("rod", 256, 18, 8, 134) + P("rodh", 52, 14, 216, 8, "", "border-radius:4px");
    s += P("", 0, 0, 0, 0, "hd", "", P("pu", -2, 24, 4, 12) + P("nv", -12, 14, 24, 14, "", "border-radius:4px"));
    return s + P("tag", 206, 110, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const qr = !/barcode|ean|upc/.test(v.slug), w = qr ? N * M : 80, h = qr ? N * M : 44, x0 = 160 - w / 2, y0 = 130 - h;
    const done = f.d > 0 ? 1 : f.p, c = ph(f, 0.9), stroke = f.on ? Math.sin(Math.PI * seg(c, 0.3, 0.7)) : 0;
    // QR: punched top to bottom; barcode: left to right
    clip(r.rv[0], qr ? `inset(0 0 ${((1 - done) * 100).toFixed(1)}% 0)` : `inset(0 ${((1 - done) * 100).toFixed(1)}% 0 0)`);
    const hx = qr ? x0 + ((Math.floor(f.t / 0.9) * 37) % w) : x0 + done * w, hy = qr ? y0 + done * h - 30 : y0 - 30;
    tf(r.hd[0], xy(hx, hy + stroke * 8 - eo(seg(f.d, 0, 0.5)) * 20));
    tx(r.ct[0], qr ? `QR ${N}×${N}` : /ean/.test(v.slug) ? "EAN-13" : /upc/.test(v.slug) ? "UPC-A" : "CODE128");
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${qr ? "QR" : "BAR"} · SVG`);
    pop(r.tag[0], f.d);
  },
};
export default def;
