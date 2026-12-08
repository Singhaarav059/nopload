// Tone / filter / adjust: a darkroom enlarger. The filter wheel turns into the
// head and the print on the easel takes on the new look from the top down.
import { P, clip, SH, io, ph, pop, seg, tf, tx, on, type Def } from "../core";

const LOOK: [RegExp, string, string][] = [
  [/gray|grey|black-and-white|threshold/, "grayscale(1) contrast(1.25)", "B/W"], [/sepia/, "sepia(.85)", "SEP"], [/blur/, "blur(2.5px)", "σ 4"],
  [/invert|negative/, "invert(1)", "INV"], [/sharpen|edge|emboss/, "contrast(1.7)", "+40"], [/duotone|tint|coloriz/, "sepia(.6) hue-rotate(180deg)", "DUO"],
  [/pixel|halftone|posterize/, "contrast(2) saturate(0)", "8 PX"], [/bright|levels|curves|adjust/, "brightness(1.18) contrast(1.15)", "+18"],
];
const def: Def = {
  cyc: 2.4,
  css: `.mx-tone .fw{border-radius:50%;background:conic-gradient(#2B2E33 0 20deg,#D8C7A4 20deg 70deg,#2B2E33 70deg 110deg,#9AA3AD 110deg 160deg,#2B2E33 160deg 200deg,#5D6470 200deg 250deg,#2B2E33 250deg 290deg,#C9B6B0 290deg 340deg,#2B2E33 340deg);box-shadow:inset 0 0 0 4px var(--a2),inset 0 0 0 5px var(--lo),0 2px 3px var(--lo)}
.mx-tone .ph{border:4px solid var(--pp);border-bottom-width:10px;border-radius:2px;background:linear-gradient(#B9C3CC,#DCE1E5 60%,#7E8896 60%);box-shadow:0 0 0 .5px var(--lo),0 2px 4px -1px var(--cs);overflow:hidden}
.mx-tone .ph u{width:18px;height:18px;border-radius:50%;background:#F2EEE6}
.mx-tone .ph s{left:0;right:0;bottom:0;height:52%;background:#6A5B54;clip-path:polygon(0 100%,0 50%,24% 20%,44% 46%,66% 8%,100% 56%,100% 100%)}
`,
  html: (v) => {
    const look = LOOK.find(([re]) => re.test(v.slug)) ?? [/./, "contrast(1.3) saturate(1.5)", "LUT"];
    const scene = `<u style="left:${30 + v.seed * 50}px;top:14px"></u><s></s>`;
    let s = SH(30, 186, 260, 14) + P("al", 34, 168, 252, 20, "", "border-radius:5px", P("lcd", 186, 3, 56, 14, "ct", "font-size:7.5px") + P("led", 14, 7.5, 5, 5, "led"));
    s += P("rod", 246, 14, 10, 156) + P("al", 120, 26, 136, 14, "", "border-radius:4px");
    s += P("fw", 58, 12, 64, 64, "fw") + P("al", 84, 18, 92, 56, "", "border-radius:10px 10px 6px 6px", P("rb", 30, 52, 32, 12, "", "border-radius:0 0 6px 6px"));
    s += P("bed", 58, 150, 152, 8, "", "border-radius:2px");
    s += P("ph", 66, 88, 136, 64, "", "", scene + P("fx", 0, 0, 128, 50, "fx", `filter:${look[1]};background:inherit`, scene));
    return s + P("tag", 206, 120, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const c = ph(f, 2.4), step = Math.floor(f.t / 2.4), m = f.on ? io(seg(c, 0, 0.35)) : 0;
    tf(r.fw[0], `rotate(${((step + m) * 90).toFixed(1)}deg)`);
    const shown = f.d > 0 ? 1 : f.p;
    clip(r.fx[0], `inset(0 0 ${((1 - shown) * 100).toFixed(1)}% 0)`);
    const lk = (LOOK.find(([re]) => re.test(v.slug)) ?? [0, 0, "LUT"])[2];
    tx(r.ct[0], `${lk} ${Math.round(shown * 100)}%`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], lk);
    pop(r.tag[0], f.d);
  },
};
export default def;
