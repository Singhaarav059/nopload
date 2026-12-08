// Calculate / convert units: a desk adding machine. Keys go down in turn, the
// number wheels roll, and the paper tape prints each line and rolls up.
import { P, SH, eo, lerp, ph, pop, seg, tf, tx, xy, type Def } from "../core";

const def: Def = {
  cyc: 0.5,
  css: `.mx-calc .k{width:22px;height:16px;border-radius:4px;background:linear-gradient(#3A3D43,#24262A);box-shadow:inset 0 1px 0 rgba(255,255,255,.14),0 2px 0 #121315,0 3px 3px -1px var(--sh);color:var(--lt);font-size:7px;display:flex;align-items:center;justify-content:center}
.mx-calc .k.eq{background:linear-gradient(#F9A441,#E6830F);color:#1F2B4D;box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 2px 0 #9A560A,0 3px 3px -1px var(--sh)}
.mx-calc .tp{overflow:hidden}
.mx-calc .ps{left:0;width:64px;background:var(--pp);box-shadow:0 0 0 .5px var(--lo)}
.mx-calc .ps b{right:8px;font-size:7px;color:var(--ink);opacity:.75;font-variant-numeric:tabular-nums}
.mx-calc .rl{border-radius:7px;background:linear-gradient(var(--pp),var(--pe));box-shadow:0 0 0 .5px var(--lo),0 2px 3px var(--lo)}`,
  html: (v) => {
    let s = SH(50, 188, 220, 14);
    const nums = ["2,400.00", "+ 350.50", "× 12", "− 1,200.00", "+ 18.25", "= 31,224.25"];
    let tape = "";
    for (let i = 0; i < 12; i++) tape += `<b style="top:${8 + i * 11}px">${nums[i % nums.length]}</b>`;
    s += P("tp", 124, 0, 64, 76, "", "", P("ps", 0, 0, 64, 150, "ps", "", tape)) + P("rl", 118, 4, 76, 14);
    s += P("al", 56, 70, 208, 116, "", "border-radius:12px 12px 8px 8px", P("lcd", 108, 12, 88, 18, "ct", "font-size:9px"));
    const keys = "789456123·0=";
    for (let i = 0; i < 12; i++) s += P(`k${keys[i] === "=" ? " eq" : ""}`, 72 + (i % 3) * 28, 108 + Math.floor(i / 3) * 18, 22, 16, "k", "", keys[i]);
    s += P("rod", 252, 96, 34, 6, "cr", "border-radius:3px;transform-origin:2px 3px") + P("rb", 280, 90, 12, 18, "", "border-radius:5px");
    return s + P("tag", 176, 150, 76, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const step = Math.floor(f.t / 0.5), c = ph(f, 0.5), down = f.on ? Math.sin(Math.PI * seg(c, 0, 0.5)) : 0;
    r.k.forEach((e, i) => tf(e, xy(0, i === (step * 7) % 11 ? down * 2 : 0)));
    const roll = f.t * 11 * 0.5;
    tf(r.ps[0], xy(0, -((roll % 66) + 66) + 76 - 8));
    const val = lerp(0, 31224.25 * (0.5 + v.seed), f.p);
    tx(r.ct[0], val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    const crank = f.on ? Math.sin(f.t * 4) * 18 : 0;
    tf(r.cr[0], `rotate(${(crank + eo(seg(f.d, 0, 0.5)) * -40).toFixed(1)}deg)`);
    tx(r.tag[0], `= ${(31224.25 * (0.5 + v.seed)).toLocaleString("en-US", { maximumFractionDigits: 2 })}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
