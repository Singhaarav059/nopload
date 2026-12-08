// Remove: a sorting belt. The documents ride past a gate; the paddle kicks the
// unwanted ones (every third) into the bin, the rest carry on.
import { P, SH, doc, eo, op, pop, seg, tf, tx, on, xy, type Def } from "../core";

const GAP = 62, SPAN = GAP * 5, GATE = 168;
const def: Def = {
  cyc: 1.1,
  css: `.mx-remove .x .tl,.mx-remove .x svg,.mx-remove .x .gd{opacity:0}
.mx-remove .rib{background:repeating-linear-gradient(90deg,#3B3E44 0 2px,var(--r1) 2px 12px)}
.mx-remove .bt{overflow:hidden;background:var(--r1);border-radius:7px;box-shadow:inset 0 1px 0 rgba(255,255,255,.12),inset 0 -2px 2px rgba(0,0,0,.4)}
.mx-remove .ro{border-radius:50%}
.mx-remove .bn{border-radius:2px 2px 6px 6px}`,
  html: (v) => {
    let s = SH(8, 188, 304, 16);
    for (let i = 0; i < 5; i++) s += doc(v, 40, 52, 0, 64, "d", i % 3 === 1 ? "x" : "");
    s += P("bt", 8, 118, 304, 14, "", "", P("rib", 0, 0, 330, 14, "rib")) + P("al ro", 4, 116, 18, 18) + P("al ro", 298, 116, 18, 18);
    s += P("nv bn", 128, 150, 64, 42, "", "", P("lcd", 12, 22, 40, 12, "ct", "font-size:7px"));
    s += P("rod", GATE - 2, 20, 6, 52) + P("al", GATE - 22, 66, 26, 6, "fl", "border-radius:3px;transform-origin:right center");
    s += P("nv", GATE - 10, 12, 22, 14, "", "border-radius:4px", P("led", 8.5, 4.5, 5, 5, "led"));
    return s + P("tag", 220, 160, 70, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const go = f.t * 52;

    tf(r.rib[0], xy((go % 12) - 12, 0));
    let kick = 0;
    r.d.forEach((e, i) => {
      const x = ((go + i * GAP) % SPAN) - 46;
      const bad = i % 3 === 1, past = x + 20 - GATE;
      if (bad && past > -8 && past < 14) kick = Math.max(kick, Math.sin(Math.PI * seg(past, -8, 14)));
      const fall = bad ? eo(seg(past, 0, 34)) : 0;
      tf(e, xy(x + fall * -8, fall * 110, fall * -28));
      op(e, 1 - seg(past, 26, 40) * (bad ? 1 : 0));
    });
    tf(r.fl[0], `rotate(${(-kick * 38).toFixed(1)}deg)`);
    const gone = Math.round(f.p * (2 + Math.floor(v.seed * 4)));
    tx(r.ct[0], `−${gone}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `−${gone} · ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
