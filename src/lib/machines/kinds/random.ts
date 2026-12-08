// Make random values / IDs / passwords: a lottery drum. The balls tumble in the
// window; one drops out per turn and takes its place in the result rack.
import { P, SH, io, lerp, op, ph, pop, seg, tf, tx, xy, type Def } from "../core";

const CX = 110, CY = 92, RD = 56, BALLS = 9, SLOTS = 8;
const CH = "K7Q2XW9M4RB8ZT3N";
const def: Def = {
  cyc: 1.1,
  css: `.mx-random .dr{border-radius:50%;background:#1A1C20;box-shadow:inset 0 0 0 8px var(--a2),inset 0 0 0 9px var(--lo),inset 0 6px 14px rgba(0,0,0,.6),0 2px 3px var(--lo),0 14px 22px -12px var(--sh)}
.mx-random .bl{width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;background:radial-gradient(circle at 36% 30%,#FFFFFF,#ECE9E2 45%,#BEB9AE);color:#1F2B4D;font-size:7.5px;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 1px rgba(0,0,0,.35)}
.mx-random .bl.ac{background:radial-gradient(circle at 36% 30%,#FFD29A,#F7941D 50%,#C26E0C)}
.mx-random .rk{border-radius:4px;background:var(--bed);box-shadow:inset 0 1px 2px var(--lo)}
.mx-random .gl{border-radius:50%;background:linear-gradient(140deg,rgba(255,255,255,.16),transparent 40%)}`,
  html: (v) => {
    let s = SH(44, 184, 252, 14) + P("rod", CX - 4, CY + RD, 8, 36) + P("al", 40, 168, 240, 20, "", "border-radius:5px", P("lcd", 168, 3, 62, 14, "ct", "font-size:7.5px"));
    s += P("dr", CX - RD - 8, CY - RD - 8, 2 * RD + 16, 2 * RD + 16);
    s += P("", CX - RD, CY - RD, 2 * RD, 2 * RD, "", "overflow:hidden;border-radius:50%", Array.from({ length: BALLS }, (_, i) => P(`bl${i === 4 ? " ac" : ""}`, RD, RD, 16, 16, "b", "", CH[(i * 5 + Math.floor(v.seed * 16)) % 16])).join(""));
    s += P("gl", CX - RD, CY - RD, 2 * RD, 2 * RD) + P("st", CX + RD - 2, CY - 8, 36, 16, "", "border-radius:0 6px 6px 0");
    s += P("rk", 186, 120, 112, 22);
    for (let i = 0; i < SLOTS; i++) s += P("bl", 0, 0, 16, 16, "o", "", "");
    s += P("bl", 0, 0, 16, 16, "fall", "", "");
    return s + P("tag", 196, 80, 92, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const spin = f.t * 3.4;
    r.b.forEach((e, i) => {
      const a = spin * (0.7 + (i % 3) * 0.18) + i * 0.7, rr = 22 + ((i * 13) % 24) + Math.sin(f.t * 2 + i) * 6 * (f.on ? 1 : 0);
      const rest = f.on ? 0 : 1 - Math.exp(-f.d * 6);
      tf(e, xy(lerp(Math.cos(a) * rr, ((i * 23) % 60) - 30, rest), lerp(Math.sin(a) * rr, 38 - (i % 3) * 12, rest)));
    });
    const out = f.d > 0 ? SLOTS : Math.min(SLOTS, Math.floor(f.p * SLOTS));
    const val = Array.from({ length: SLOTS }, (_, i) => CH[(i * 7 + Math.floor(v.seed * 97)) % 16]).join("");
    r.o.forEach((e, i) => { tx(e, val[i]); tf(e, xy(196 + i * 13 + 6, 131, 0, 0.82)); op(e, i < out ? 1 : 0); });
    const c = ph(f, 1.1), k = io(seg(c, 0.2, 0.9)), slot = Math.min(SLOTS - 1, out);
    tx(r.fall[0], val[slot]);
    tf(r.fall[0], xy(lerp(CX + RD + 30, 196 + slot * 13 + 6, k), lerp(CY, 131, k) - Math.sin(Math.PI * k) * 14, 0, 0.82));
    op(r.fall[0], f.on && out < SLOTS ? 1 : 0);
    tx(r.ct[0], `${out}/${SLOTS}`);
    tx(r.tag[0], val);
    pop(r.tag[0], f.d);
  },
};
export default def;
