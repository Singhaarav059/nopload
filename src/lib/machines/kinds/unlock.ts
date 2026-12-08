// Unlock / decrypt / repair: a padlock on the document. The key works the
// cylinder (a quarter turn, back, again) and the shackle springs open at the end.
import { P, SH, doc, eo, io, lerp, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const def: Def = {
  cyc: 1.6,
  css: `.mx-unlock .sk{border:9px solid var(--c3);border-bottom:0;border-radius:34px 34px 0 0;background:none;box-shadow:inset 0 2px 0 rgba(255,255,255,.25)}
.mx-unlock .kh{border-radius:50%;background:radial-gradient(circle,#101113 0 30%,var(--s2) 32%,var(--s1) 62%,var(--c4) 64%);box-shadow:0 1px 0 var(--hi)}
.mx-unlock .bw{border-radius:50%;background:radial-gradient(circle,transparent 0 6px,var(--c2) 6.5px,var(--c3) 12px,var(--c4) 13px);box-shadow:0 2px 4px -1px var(--sh)}
.mx-unlock .sn{border-radius:2px;background:linear-gradient(90deg,var(--c3),var(--c2),var(--c3))}`,
  html: (v) => {
    let s = SH(40, 186, 120, 14) + doc(v, 96, 124, 44, 62, "", "") + SH(150, 186, 130, 14);
    s += P("sk", 174, 26, 68, 70, "sk");
    s += P("al", 160, 82, 96, 100, "", "border-radius:12px", P("kh", 34, 26, 28, 28) + P("lcd", 18, 74, 60, 14, "ct", "font-size:7.5px") + P("led", 45.5, 64, 5, 5, "led"));
    s += P("", 208, 122, 0, 0, "ky", "", P("sn", -3, -22, 6, 24) + P("bw", -13, -48, 26, 26));
    return s + P("tag", 48, 40, 88, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const c = ph(f, 1.6), turn = f.on ? io(seg(c, 0.1, 0.45)) - io(seg(c, 0.6, 0.95)) : 0;
    const open = io(seg(f.d, 0.1, 0.45));
    const a = lerp(turn * 70, 90, open);
    tf(r.ky[0], `rotate(${a.toFixed(1)}deg)`);
    const pop2 = eo(seg(f.d, 0.4, 0.75));
    tf(r.sk[0], `${xy(-pop2 * 0, -pop2 * 16)} rotateY(${(pop2 * 32).toFixed(1)}deg)`);
    tx(r.ct[0], f.d > 0.4 ? `${v.from} ✓` : `${v.from} ${Math.round(f.p * 100)}%`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${v.from} · ✓`);
    pop(r.tag[0], f.d, 0.6);
  },
};
export default def;
