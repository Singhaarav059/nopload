// Speak / listen: a tape reader. The text tape runs off the reel under the
// reading head, and the sound it makes moves on the scope beside the speaker.
import { P, SH, pop, tf, tx, on, xy, type Def } from "../core";

const BARS = 14;
const def: Def = {
  cyc: 1,
  css: `.mx-speak .rl{border-radius:50%;background:radial-gradient(circle,var(--c4) 0 5px,var(--a1) 5.5px 9px,var(--a2) 9.5px 100%);box-shadow:inset 0 0 0 1px var(--lo),0 2px 3px var(--lo),0 10px 16px -10px var(--sh)}
.mx-speak .sp{left:-1px;width:2px;border-radius:1px;background:var(--lo)}
.mx-speak .tp{overflow:hidden;background:var(--pp);box-shadow:0 0 0 .5px var(--lo),0 1px 2px var(--lo)}
.mx-speak .wd{top:6px;height:4px;width:640px;background:repeating-linear-gradient(90deg,var(--ink) 0 14px,transparent 14px 18px,var(--ink) 18px 26px,transparent 26px 32px,var(--ink) 32px 52px,transparent 52px 60px);opacity:.5}
.mx-speak .gr{border-radius:50%;background:radial-gradient(circle,#2A2C30 0 1.3px,transparent 1.6px) 0 0/6px 6px,var(--s1);box-shadow:inset 0 0 0 3px var(--a2),inset 0 0 0 4px var(--lo),inset 0 3px 6px rgba(0,0,0,.25)}
.mx-speak .br{bottom:6px;width:3px;height:24px;border-radius:1px;background:var(--lt);transform-origin:50% 100%}`,
  html: () => {
    let s = SH(10, 186, 300, 14) + P("al", 14, 150, 182, 34, "", "border-radius:6px", P("lcd", 112, 10, 56, 14, "ct", "font-size:7.5px") + P("led", 14, 14.5, 5, 5, "led"));
    s += P("rl", 18, 66, 76, 76, "rl", "", P("sp", 38, 8, 2, 22) + P("sp", 38, 46, 2, 22) + P("sp", 8, 37, 22, 2) + P("sp", 46, 37, 22, 2));
    s += P("tp", 56, 132, 150, 16, "", "", P("wd", 0, 6, 640, 4, "wd"));
    s += P("nv", 118, 106, 34, 30, "", "border-radius:5px 5px 2px 2px", P("st", 13, 26, 8, 6, "", "border-radius:1px"));
    s += P("al", 214, 24, 92, 162, "", "border-radius:8px", P("lcd", 8, 8, 76, 40, "", "", Array.from({ length: BARS }, (_, i) => `<i class="br" data-r="b" style="left:${7 + i * 4.6}px"></i>`).join("")) + P("gr", 12, 62, 68, 68) + P("sc", 8, 150, 4, 4) + P("sc", 80, 150, 4, 4));
    return s + P("tag", 30, 30, 76, 16, "tag", "opacity:0");
  },
  draw: (r, f) => {
    const run = f.t * 40;
    tf(r.wd[0], xy(-(run % 60), 0));
    tf(r.rl[0], `rotate(${(-run * 1.6).toFixed(1)}deg)`);
    r.b.forEach((e, i) => {
      const a = f.on ? 0.2 + 0.8 * Math.abs(Math.sin(f.t * 7 + i * 0.9) * Math.sin(f.t * 2.3 + i * 0.4)) : 0.12;
      tf(e, `scaleY(${a.toFixed(3)})`);
    });
    const secs = Math.round(f.p * 95);
    tx(r.ct[0], `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `▶ 01:35 WAV`);
    pop(r.tag[0], f.d);
  },
};
export default def;
