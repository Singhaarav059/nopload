// Protect / encrypt: a vault door. The file drops through the slot, the dial
// turns its combination back and forth, and the bolts throw when it is done.
import { P, SH, doc, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const CX = 150, CY = 112;
const def: Def = {
  cyc: 2.4,
  css: `.mx-protect .dl{border-radius:50%;background:radial-gradient(circle at 50% 40%,var(--a1),var(--a2) 75%);box-shadow:inset 0 0 0 1px var(--lo),0 2px 3px var(--lo),0 8px 14px -6px var(--sh)}
.mx-protect .tk{left:${CX - 0.5}px;top:${CY - 33}px;width:1px;height:5px;background:var(--mut);transform-origin:50% 33px}
.mx-protect .gp{border-radius:50%;background:linear-gradient(var(--n1),var(--n2));box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 1px 2px var(--lo)}
.mx-protect .bo{height:9px;border-radius:0 4px 4px 0}
.mx-protect .slot{border-radius:2px;background:#0E0F11;box-shadow:inset 0 1px 2px #000,0 1px 0 var(--hi)}`,
  html: (v) => {
    let s = SH(56, 186, 208, 16);
    for (let i = 0; i < 3; i++) s += P("rod bo", 222, 64 + i * 40, 30, 9, "bo");
    s += P("", 0, 0, 0, 0, "", "", `<i style="left:${CX - 28}px;top:-96px;width:56px;height:128px;overflow:hidden">${doc(v, 50, 64, 3, 40, "dc")}</i>`);
    s += P("al", 62, 22, 176, 168, "", "border-radius:12px", P("st", 10, 10, 156, 148, "", "border-radius:8px;box-shadow:inset 0 1px 2px var(--lo),0 1px 0 var(--hi)") + P("slot", CX - 62 - 28, 10, 56, 4));
    for (let i = 0; i < 24; i++) s += `<i class="tk" style="transform:rotate(${i * 15}deg);height:${i % 6 ? 4 : 7}px"></i>`;
    s += P("dl", CX - 28, CY - 28, 56, 56, "dl", "", P("gp", 18, 18, 20, 20) + P("", 27, 3, 2, 8, "", "background:var(--n2);border-radius:1px"));
    s += P("al", 204, 98, 22, 22, "hw", "border-radius:50%", P("rod", 9, -12, 4, 46, "", "border-radius:2px") + P("rod", -12, 9, 46, 4, "", "border-radius:2px") + P("gp", 5, 5, 12, 12));
    return s + P("lcd", 92, 160, 64, 14, "ct", "font-size:7.5px") + P("led", 170, 164.5, 5, 5, "led") + P("tag", 196, 196, 80, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    // the file drops into the slot as the job starts
    tf(r.dc[0], xy(0, lerp(0, 110, io(f.k))));
    op(r.dc[0], 1 - seg(f.k, 0.85, 1));
    // dial: right to a number, back left, right again (one turn of the code per cycle)
    const c = ph(f, 2.4), A = [0, 140, -80, 200], q = Math.floor(c * 3), u = io(seg((c * 3) % 1, 0.1, 0.8));
    const dial = f.on ? lerp(A[q], A[q + 1], u) + Math.floor(f.t / 2.4) * 30 : 0;
    tf(r.dl[0], `rotate(${dial.toFixed(1)}deg)`);
    const lock = io(seg(f.d, 0.15, 0.55));
    r.bo.forEach((e, i) => tf(e, xy(lerp(-26, 0, Math.max(0, lock - i * 0.08) / (1 - i * 0.08 || 1)), 0)));
    tf(r.hw[0], `rotate(${(lock * 90).toFixed(1)}deg)`);
    const enc = v.slug.includes("pdf") ? "AES-256" : "AES-GCM";
    tx(r.ct[0], f.d > 0.5 ? enc : `${Math.round(f.p * 100)}%`);
    on(r.led[0], "on", f.on || f.d > 0.5);
    tx(r.tag[0], `${enc} · ${v.to}`);
    pop(r.tag[0], f.d, 0.55);
  },
};
export default def;
