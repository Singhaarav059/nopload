// Retime media (speed, tempo, reverse, loop, fade, volume): a reel-to-reel deck.
// The reels and the tape run at the tool's speed (backwards for reverse), past
// the capstan and the heads; the counter shows the factor.
import { P, SH, pop, tf, tx, on, type Def } from "../core";

const def: Def = {
  cyc: 1,
  css: `.mx-retime .rl{border-radius:50%;background:radial-gradient(circle,var(--c4) 0 4px,var(--a1) 4.5px 9px,transparent 9.5px),radial-gradient(circle,#2B2621 0 60%,transparent 60.5%),conic-gradient(var(--a2) 0 30deg,transparent 30deg 120deg,var(--a2) 120deg 150deg,transparent 150deg 240deg,var(--a2) 240deg 270deg,transparent 270deg);box-shadow:0 0 0 2px var(--a2),0 0 0 3px var(--lo),0 10px 16px -10px var(--sh)}
.mx-retime .tp{height:2px;background:#2B2621}
.mx-retime .hd{border-radius:3px}
.mx-retime .cp{border-radius:50%}`,
  html: (v) => {
    let s = SH(22, 186, 276, 16) + P("al", 24, 14, 272, 174, "", "border-radius:12px");
    s += P("tp", 78, 150, 164, 2) + P("tp", 52, 110, 2, 40, "", "transform:rotate(-30deg);transform-origin:top") + P("tp", 266, 110, 2, 40, "", "transform:rotate(30deg);transform-origin:top");
    s += P("rl", 36, 24, 104, 104, "r") + P("rl", 180, 24, 104, 104, "r");
    s += P("st hd", 124, 140, 18, 16) + P("st hd", 146, 140, 18, 16) + P("rod cp", 176, 140, 14, 14, "cp") + P("rb cp", 190, 144, 12, 12);
    s += P("lcd", 132, 164, 56, 16, "ct", "font-size:8px") + P("led", 116, 169.5, 5, 5, "led");
    return s + P("tag", 210, 196, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const s = v.slug, rev = /reverse/.test(s), sp = /speed|tempo/.test(s) ? 1.5 + v.seed : 1;
    const dir = rev ? -1 : 1, a = f.t * 120 * sp * dir;
    r.r.forEach((e) => tf(e, `rotate(${a.toFixed(1)}deg)`));
    tf(r.cp[0], `rotate(${(a * 3).toFixed(1)}deg)`);
    const lab = rev ? "REV" : /loop/.test(s) ? "∞" : /fade/.test(s) ? "◢ 3 S" : /mute/.test(s) ? "0 dB" : /volume|stereo/.test(s) ? "+6 dB" : /pitch/.test(s) ? "+2 ST" : /stabil/.test(s) ? "≈ 0" : `${sp.toFixed(2)}×`;
    tx(r.ct[0], lab);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${lab} · ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
