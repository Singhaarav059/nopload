// Record (screen, webcam, voice): a film camera. The two reels turn, the
// recording lamp blinks once a second and the counter runs.
import { P, SH, on, pop, tf, tx, type Def } from "../core";

const def: Def = {
  cyc: 1,
  css: `.mx-record .rl{border-radius:50%;background:radial-gradient(circle,var(--c4) 0 4px,var(--a1) 4.5px 8px,transparent 8.5px),conic-gradient(var(--a2) 0 40deg,var(--a1) 40deg 80deg,var(--a2) 80deg 160deg,var(--a1) 160deg 200deg,var(--a2) 200deg 280deg,var(--a1) 280deg 320deg,var(--a2) 320deg);box-shadow:inset 0 0 0 1px var(--lo),0 2px 3px var(--lo),0 10px 16px -10px var(--sh)}
.mx-record .hl{border-radius:50%;background:var(--r2);box-shadow:inset 0 1px 1px #000}
.mx-record .ln{border-radius:50%;background:radial-gradient(circle at 50% 50%,#0B0C0E 0 34%,#24262B 36% 52%,#0F1012 54% 70%,var(--r1) 72%);box-shadow:0 0 0 3px var(--a2),0 0 0 4px var(--lo),0 4px 8px -2px var(--sh)}
.mx-record .gl{border-radius:50%;background:linear-gradient(135deg,rgba(255,255,255,.35),transparent 30%)}
.mx-record .rc{border-radius:50%;background:#4A4E55;box-shadow:inset 0 1px 1px rgba(0,0,0,.6)}
.mx-record .rc.on{background:var(--ac)}`,
  html: () => {
    let s = SH(48, 184, 224, 16);
    s += P("rl", 70, 4, 70, 70, "r") + P("rl", 150, 0, 78, 78, "r");
    s += P("rb", 52, 66, 200, 112, "", "border-radius:12px", P("al", 10, 10, 120, 24, "", "border-radius:5px", P("lcd", 52, 5, 60, 14, "ct", "font-size:7.5px") + P("rc", 14, 9.5, 6, 6, "rec")) + P("st", 146, 12, 40, 20, "", "border-radius:4px"));
    s += P("al", 238, 98, 30, 52, "", "border-radius:6px");
    s += P("ln", 108, 96, 68, 68) + P("gl", 112, 100, 60, 60);
    return s + P("tag", 196, 194, 82, 16, "tag", "opacity:0");
  },
  draw: (r, f) => {
    r.r.forEach((e, i) => tf(e, `rotate(${(f.t * (i ? 110 : 140)).toFixed(1)}deg)`));
    on(r.rec[0], "on", f.on && f.t % 1 < 0.6);
    const s = Math.floor(f.t);
    const tc = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}:${String(Math.floor((f.t % 1) * 24)).padStart(2, "0")}`;
    tx(r.ct[0], tc);
    tx(r.tag[0], `● ${tc.slice(0, 5)} WEBM`);
    pop(r.tag[0], f.d);
  },
};
export default def;
