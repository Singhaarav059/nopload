// Extract: a gantry with tweezers. The head picks the matching pieces out of the
// document, one per stroke, and lays them in a rubber specimen tray.
import { P, SH, doc, eo, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const SX = 78, TX = 236, SLOTS = 6;
const def: Def = {
  cyc: 2.2,
  css: `.mx-extract .pc{width:16px;height:10px;border-radius:1px;background:var(--pp);box-shadow:0 0 0 .5px var(--lo),0 1px 1px var(--lo)}
.mx-extract .pc:after{content:"";position:absolute;left:3px;right:3px;top:4px;height:2px;background:var(--mk);border-radius:1px}
.mx-extract .hl{border-radius:1px;background:var(--mk);opacity:.22}
.mx-extract .pr{width:2px;height:30px;border-radius:1px;transform-origin:top}`,
  html: (v) => {
    let s = SH(24, 184, 272, 16) + P("al", 26, 168, 268, 20, "", "border-radius:5px");
    s += P("rod", 34, 26, 7, 144) + P("rod", 279, 26, 7, 144) + P("rodh", 30, 22, 260, 7, "", "border-radius:3px");
    s += doc(v, 80, 104, SX - 40, 62);
    s += P("hl", SX - 28, 92, 40, 7) + P("hl", SX - 22, 118, 46, 7) + P("hl", SX - 28, 144, 30, 7);
    s += P("rb", 196, 132, 82, 38, "", "border-radius:5px;box-shadow:inset 0 2px 4px rgba(0,0,0,.5),0 1px 0 var(--hi)");
    for (let i = 0; i < SLOTS; i++) s += `<i class="pc" data-r="t" style="left:${204 + (i % 3) * 23}px;top:${139 + Math.floor(i / 3) * 14}px;--mk:${v.mark}"></i>`;
    s += P("pc", 0, 0, 16, 10, "pick", `--mk:${v.mark}`);
    s += P("", 0, 0, 0, 0, "hd", "", P("rod pr", -4, 10, 2, 30, "p1") + P("rod pr", 2, 10, 2, 30, "p2") + P("nv", -12, -2, 24, 14, "", "border-radius:3px", P("led", 9.5, 4.5, 5, 5, "led")));
    return s + P("lcd", 210, 176, 56, 10, "ct", "font-size:7px;height:10px") + P("tag", 196, 108, 82, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const c = f.on ? ph(f, 2.2) : 0;
    const placed = Math.min(SLOTS, Math.floor(f.p * SLOTS + 0.001));
    const move = io(seg(c, 0.4, 0.6)) - io(seg(c, 0.86, 1));
    const down = Math.max(Math.sin(Math.PI * seg(c, 0.02, 0.36)), Math.sin(Math.PI * seg(c, 0.62, 0.84)));
    const x = lerp(SX, TX - 30 + (placed % 3) * 23, move), y = 28 + down * (move > 0.5 ? 92 : 56);
    const shut = c > 0.14 && c < 0.74 ? 1 : 0;
    tf(r.hd[0], xy(x, y));
    tf(r.p1[0], `rotate(${shut ? 0 : 7}deg)`);
    tf(r.p2[0], `rotate(${shut ? 0 : -7}deg)`);
    const carry = c > 0.17 && c < 0.74 && f.on;
    tf(r.pick[0], xy(x - 8, y + 38));
    op(r.pick[0], carry ? 1 : 0);
    r.t.forEach((e, i) => op(e, i < placed ? 1 : 0));
    tx(r.ct[0], `+${placed * 2 + (v.n % 2)}`);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${placed * 2 + (v.n % 2)} → ${v.to}`);
    pop(r.tag[0], f.d);
    tf(r.hd[0], xy(lerp(x, 160, eo(f.d)), lerp(y, 28, eo(f.d))));
  },
};
export default def;
