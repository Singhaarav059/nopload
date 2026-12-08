// Time (timers, clocks, dates): a chronograph. The hands run, the tangerine
// seconds hand sweeps, and the readout under the dial keeps the count.
import { P, SH, pop, tf, tx, type Def } from "../core";

const CX = 160, CY = 100, R = 66;
const def: Def = {
  cyc: 1,
  css: `.mx-time .cs{border-radius:50%;background:radial-gradient(circle at 50% 30%,var(--a1),var(--a2) 80%);box-shadow:inset 0 0 0 1px var(--lo),inset 0 2px 0 var(--hi),0 2px 3px var(--lo),0 14px 22px -12px var(--sh)}
.mx-time .fc{border-radius:50%;background:var(--pp);box-shadow:inset 0 0 0 1px var(--lo),inset 0 4px 8px -4px var(--sh)}
.mx-time .mt{border-radius:50%;background:repeating-conic-gradient(var(--ink) 0 .6deg,transparent .6deg 6deg);opacity:.35;-webkit-mask:radial-gradient(closest-side,transparent 90%,#000 91%);mask:radial-gradient(closest-side,transparent 90%,#000 91%)}
.mx-time .tk{left:${CX - 1}px;top:${CY - R + 8}px;width:2px;height:9px;background:var(--ink);transform-origin:50% ${R - 8}px}
.mx-time .hd{left:${CX - 2}px;border-radius:2px;background:var(--n2);transform-origin:50% 100%}
.mx-time .sd{left:${CX - 0.75}px;top:${CY - R + 10}px;width:1.5px;height:${R + 4}px;background:var(--ac);transform-origin:50% ${R - 10}px}
.mx-time .pu{border-radius:3px}`,
  html: (v) => {
    let s = SH(84, 184, 152, 16) + P("st pu", CX - 7, CY - R - 22, 14, 10) + P("st pu", CX + 38, CY - R - 4, 12, 9, "", "transform:rotate(40deg)") + P("st pu", CX - 50, CY - R - 4, 12, 9, "", "transform:rotate(-40deg)");
    s += P("cs", CX - R - 12, CY - R - 12, 2 * R + 24, 2 * R + 24) + P("fc", CX - R, CY - R, 2 * R, 2 * R) + P("mt", CX - R + 3, CY - R + 3, 2 * R - 6, 2 * R - 6);
    for (let i = 0; i < 12; i++) s += `<i class="tk" style="transform:rotate(${i * 30}deg);${i % 3 ? "height:6px;opacity:.6" : ""}"></i>`;
    s += P("lcd", CX - 26, CY + 22, 52, 13, "ct", "font-size:7.5px");
    s += P("hd", CX - 2, CY - 34, 4, 34, "h") + P("hd", CX - 1.5, CY - 52, 3, 52, "m", "width:3px") + P("sd", CX - 0.75, CY - R + 10, 1.5, R + 4, "s") + P("nv", CX - 5, CY - 5, 10, 10, "", "border-radius:50%");
    return s + P("tag", 196, 186, 76, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f) => {
    const t = f.t * 6; // a little faster than life, so a short job still shows movement
    tf(r.s[0], `rotate(${((t % 60) * 6).toFixed(1)}deg)`);
    tf(r.m[0], `rotate(${(((t / 60) % 60) * 6 + 60).toFixed(1)}deg)`);
    tf(r.h[0], `rotate(${(((t / 3600) % 12) * 30 + 300).toFixed(1)}deg)`);
    const s = Math.floor(t);
    const fmt = `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
    tx(r.ct[0], fmt);
    tx(r.tag[0], fmt);
    pop(r.tag[0], f.d);
  },
};
export default def;
