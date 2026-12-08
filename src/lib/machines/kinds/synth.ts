// Sound synthesis (tones, waves, beats, metronome): an oscillator panel. The
// knobs set the wave and the scope draws it as it runs.
import { P, SH, pop, tf, tx, on, xy, type Def } from "../core";

const def: Def = {
  cyc: 1,
  css: `.mx-synth svg{width:100%;height:100%;overflow:visible}
.mx-synth path{fill:none;stroke:var(--lt);stroke-width:1.6;stroke-linejoin:round}
.mx-synth .gd{background:linear-gradient(90deg,rgba(255,255,255,.06) 1px,transparent 1px) 0 0/20px 100%,linear-gradient(rgba(255,255,255,.06) 1px,transparent 1px) 0 0/100% 15px}
.mx-synth .pt{border-radius:1px;background:var(--n2)}
.mx-synth .jk{border-radius:50%;background:radial-gradient(circle,#0E0F11 0 3px,var(--c3) 3.5px 6px,var(--c4) 6.5px)}`,
  html: (v) => {
    const sq = /square|dtmf/.test(v.slug), saw = /saw/.test(v.slug);
    let d = "M0 30";
    for (let x = 0; x <= 400; x += 4) {
      const u = (x / 50) * Math.PI;
      const y = sq ? (Math.sin(u) > 0 ? 12 : 48) : saw ? 48 - ((x % 50) / 50) * 36 : 30 - Math.sin(u) * 18;
      d += `L${x} ${y.toFixed(1)}`;
    }
    let s = SH(20, 186, 280, 14) + P("al", 22, 22, 276, 166, "", "border-radius:12px");
    s += P("lcd", 36, 34, 170, 70, "", "overflow:hidden;display:block", P("gd", 0, 0, 170, 70) + P("", 0, 5, 400, 60, "wv", "", `<svg viewBox="0 0 400 60" preserveAspectRatio="none"><path d="${d}"/></svg>`));
    for (let i = 0; i < 3; i++) s += P("kb", 40 + i * 56, 120, 40, 40, "k", "", P("pt", 19, 4, 2, 9));
    s += P("lcd", 220, 34, 64, 18, "ct", "font-size:8px") + P("led", 226, 66, 5, 5, "led") + P("jk", 248, 120, 18, 18) + P("jk", 248, 148, 18, 18) + P("sc", 30, 30, 4, 4) + P("sc", 286, 30, 4, 4);
    return s + P("tag", 218, 196, 74, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    tf(r.wv[0], xy(-((f.t * 90) % 100), 0));
    r.k.forEach((e, i) => tf(e, `rotate(${(-120 + 240 * ((0.3 + i * 0.22 + (f.on ? Math.sin(f.t * 0.7 + i) * 0.08 : 0)) % 1)).toFixed(1)}deg)`));
    const met = /metronome/.test(v.slug), beat = /binaural/.test(v.slug);
    const val = met ? `${Math.round(96 + v.seed * 60)} BPM` : beat ? "10 HZ Δ" : `${Math.round(220 + v.seed * 660)} HZ`;
    tx(r.ct[0], val);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${val} · ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
